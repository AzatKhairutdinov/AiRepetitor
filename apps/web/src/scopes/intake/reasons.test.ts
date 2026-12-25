import { describe, expect, it } from "vitest";
import { REASONS, windowVoice } from "./reasons.ts";

describe("windowVoice", () => {
  it("leaves a voice that works as it is", () => {
    expect(windowVoice({ kind: "recording" })).toEqual({ kind: "recording" });
  });

  it.each([
    ["refused", REASONS.microphone],
    ["noMicrophone", REASONS.recording],
    ["failed", REASONS.recording],
  ] as const)("gives a failure the words of the upload window: %s", (problem, reason) => {
    expect(windowVoice({ kind: "failed", problem })).toEqual({ kind: "failed", reason });
  });
});
