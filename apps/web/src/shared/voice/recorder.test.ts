import { afterEach, describe, expect, it, vi } from "vitest";
import {
  canRecord,
  pickRecordingType,
  recordingName,
  RecordingFailure,
  startRecording,
} from "./recorder.ts";

afterEach(() => vi.unstubAllGlobals());

describe("pickRecordingType", () => {
  it("prefers MP4, which Safari records", () => {
    const type = pickRecordingType(() => true);
    expect(type).toMatchObject({ recorder: "audio/mp4", extension: "m4a" });
  });

  it("takes WebM with Opus when MP4 is not supported", () => {
    const type = pickRecordingType((mime) => mime === "audio/webm;codecs=opus");
    expect(type).toMatchObject({
      recorder: "audio/webm;codecs=opus",
      file: "audio/webm",
      extension: "webm",
    });
  });

  it("gives nothing when the browser supports none", () => {
    expect(pickRecordingType(() => false)).toBeUndefined();
  });
});

describe("recordingName", () => {
  it("names the recording «Запись голоса» with the date and the time", () => {
    expect(recordingName(new Date(2026, 11, 6, 8, 5), "webm")).toBe(
      "Запись голоса 2026-12-06 08-05.webm",
    );
  });
});

/** A MediaRecorder that gives one chunk when it stops. */
class FakeRecorder {
  static isTypeSupported = (mime: string): boolean => mime === "audio/webm;codecs=opus";
  state: "inactive" | "recording" = "inactive";
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;
  start() {
    this.state = "recording";
  }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["voice"]) });
    this.onstop?.();
  }
}

function stubDevice(getUserMedia: () => Promise<unknown>) {
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
}

describe("startRecording", () => {
  it("gives the recording as a webm audio file and lets the microphone go", async () => {
    const stopTrack = vi.fn();
    stubDevice(async () => ({ getTracks: () => [{ stop: stopTrack }] }));
    const recording = await startRecording();
    const file = await recording.stop();
    expect(file.name).toMatch(/^Запись голоса \d{4}-\d{2}-\d{2} \d{2}-\d{2}\.webm$/);
    expect(file.type).toBe("audio/webm");
    expect(file.size).toBeGreaterThan(0);
    expect(stopTrack).toHaveBeenCalledOnce();
  });

  it.each([
    ["NotAllowedError", "refused"],
    ["SecurityError", "refused"],
    ["NotFoundError", "noMicrophone"],
    ["NotReadableError", "failed"],
  ])("says what the browser's %s means: %s", async (name, problem) => {
    stubDevice(async () => {
      throw new DOMException("no", name);
    });
    const failure = await startRecording().catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(RecordingFailure);
    expect(failure).toMatchObject({ problem });
  });

  it("fails when the browser supports no recording format", async () => {
    stubDevice(async () => ({ getTracks: () => [] }));
    vi.stubGlobal(
      "MediaRecorder",
      class extends FakeRecorder {
        static override isTypeSupported = () => false;
      },
    );
    await expect(startRecording()).rejects.toMatchObject({ problem: "failed" });
    expect(canRecord()).toBe(false);
  });
});

describe("canRecord", () => {
  it("is true for a browser with a microphone interface and a format to record", () => {
    stubDevice(async () => ({ getTracks: () => [] }));
    expect(canRecord()).toBe(true);
  });

  it("is false for a browser with no microphone interface", () => {
    vi.stubGlobal("MediaRecorder", FakeRecorder);
    vi.stubGlobal("navigator", {});
    expect(canRecord()).toBe(false);
  });
});
