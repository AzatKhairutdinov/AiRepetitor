import { describe, expect, it } from "vitest";
import { ACCEPT, EMPTY_FILE, UNSUPPORTED_FORMAT, checkFile, kindOf } from "./index.ts";

describe("kindOf for webm", () => {
  it("treats a webm file with an audio type as audio", () => {
    expect(kindOf("Запись голоса.webm", "audio/webm")).toBe("audio");
    expect(kindOf("Запись голоса.webm", "audio/webm;codecs=opus")).toBe("audio");
    expect(kindOf("Запись голоса.WEBM", "Audio/WebM")).toBe("audio");
  });

  it("treats a webm file with a video type as video", () => {
    expect(kindOf("урок.webm", "video/webm")).toBe("video");
  });

  it("keeps a webm file without a type as video", () => {
    expect(kindOf("урок.webm", "")).toBe("video");
  });

  it("still rejects a webm file with a type of another kind", () => {
    expect(kindOf("урок.webm", "image/png")).toBeNull();
  });

  it("does not make audio of another extension from an audio type", () => {
    expect(kindOf("фото.jpg", "audio/webm")).toBeNull();
  });
});

describe("checkFile for a voice recording", () => {
  it("accepts a webm recording as audio", () => {
    expect(
      checkFile({ fileName: "Запись голоса.webm", mimeType: "audio/webm", size: 1000 }),
    ).toEqual({ ok: true, kind: "audio" });
  });

  it("applies the media length limit to it", () => {
    const verdict = checkFile({
      fileName: "Запись голоса.webm",
      mimeType: "audio/webm",
      size: 1000,
      durationSeconds: 3 * 60 * 60,
    });
    expect(verdict.ok).toBe(false);
  });
});

describe("kindOf for phone voice notes", () => {
  it.each(["m4a", "aac", "opus", "amr"])("accepts .%s as audio", (extension) => {
    expect(kindOf(`Голосовое.${extension}`, "")).toBe("audio");
    expect(kindOf(`Голосовое.${extension.toUpperCase()}`, `audio/${extension}`)).toBe("audio");
    expect(ACCEPT.split(",")).toContain(`.${extension}`);
  });

  it("accepts the types phones report for an m4a", () => {
    expect(kindOf("Голосовое.m4a", "audio/x-m4a")).toBe("audio");
    expect(kindOf("Голосовое.m4a", "audio/mp4")).toBe("audio");
    expect(kindOf("Голосовое.m4a", "video/mp4")).toBe("audio");
  });

  it("reads the extension when the type is generic", () => {
    expect(kindOf("Голосовое.m4a", "application/octet-stream")).toBe("audio");
    expect(kindOf("Голосовое.amr", "application/octet-stream")).toBe("audio");
    expect(kindOf("Урок.pdf", "application/octet-stream")).toBe("pdf");
  });

  it("still rejects an audio extension with a type of another kind", () => {
    expect(kindOf("Голосовое.m4a", "image/png")).toBeNull();
  });
});

describe("checkFile for an empty file", () => {
  it("refuses a file of size 0", () => {
    expect(checkFile({ fileName: "Урок.pdf", mimeType: "application/pdf", size: 0 })).toEqual({
      ok: false,
      reason: EMPTY_FILE,
    });
  });

  it("names the format first when both are wrong", () => {
    expect(checkFile({ fileName: "Архив.exe", mimeType: "", size: 0 })).toEqual({
      ok: false,
      reason: UNSUPPORTED_FORMAT,
    });
  });

  it("accepts a voice note of one byte", () => {
    expect(checkFile({ fileName: "Голосовое.m4a", mimeType: "", size: 1 })).toEqual({
      ok: true,
      kind: "audio",
    });
  });
});
