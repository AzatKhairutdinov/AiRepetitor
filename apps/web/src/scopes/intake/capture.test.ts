import { describe, expect, it } from "vitest";
import { captureSupport } from "./capture.ts";

describe("captureSupport", () => {
  const phone = { hasMediaDevices: true, hasRecorder: true, coarsePointer: true };

  it("offers both controls on a phone", () => {
    expect(captureSupport(phone)).toEqual({ photo: true, voice: true });
  });

  it("offers the camera but not the voice when the browser cannot record", () => {
    expect(captureSupport({ ...phone, hasRecorder: false })).toEqual({ photo: true, voice: false });
  });

  it("offers neither on a device without a coarse pointer", () => {
    expect(captureSupport({ ...phone, coarsePointer: false })).toEqual({
      photo: false,
      voice: false,
    });
  });

  it("offers neither when the browser has no media devices", () => {
    expect(captureSupport({ ...phone, hasMediaDevices: false })).toEqual({
      photo: false,
      voice: false,
    });
  });
});
