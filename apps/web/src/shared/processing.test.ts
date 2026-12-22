import { describe, expect, it } from "vitest";
import { POLL_MS, lessonsPollInterval } from "./processing.ts";

const answer = (status: number, ...statuses: string[]) =>
  ({ status, data: { items: statuses.map((s) => ({ status: s })) } }) as Parameters<
    typeof lessonsPollInterval
  >[0];

describe("lessonsPollInterval", () => {
  it.each(["uploading", "uploaded", "queued", "processing"])(
    "reads the list again while a lesson is %s",
    (status) => {
      expect(lessonsPollInterval(answer(200, "digestReady", status))).toBe(POLL_MS);
    },
  );

  it("stops when every lesson is ready or failed, or there is none", () => {
    expect(lessonsPollInterval(answer(200, "digestReady", "failed"))).toBe(false);
    expect(lessonsPollInterval(answer(200))).toBe(false);
  });

  it("goes on while the server fails, and not after a refusal", () => {
    expect(lessonsPollInterval(answer(502))).toBe(POLL_MS);
    expect(lessonsPollInterval(answer(404))).toBe(false);
  });

  it("starts nothing before the first answer", () => {
    expect(lessonsPollInterval(undefined)).toBe(false);
  });
});
