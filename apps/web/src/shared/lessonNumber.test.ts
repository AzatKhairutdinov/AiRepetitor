import { describe, expect, it } from "vitest";
import { lessonNumber } from "./lessonNumber.ts";

// The newest first, as the API lists them.
const lessons = [{ id: "third" }, { id: "second" }, { id: "first" }];

describe("lessonNumber", () => {
  it("counts from the oldest lesson as 1", () => {
    expect(lessons.map((l) => lessonNumber(lessons, l.id))).toEqual([3, 2, 1]);
  });

  it("lowers the numbers of later lessons when a lesson is deleted", () => {
    const left = lessons.filter((l) => l.id !== "second");
    expect(lessonNumber(left, "third")).toBe(2);
    expect(lessonNumber(left, "first")).toBe(1);
  });

  it("has no number for a lesson that is not in the list", () => {
    expect(lessonNumber(lessons, "gone")).toBeUndefined();
  });
});
