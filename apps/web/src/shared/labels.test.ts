import { describe, expect, it } from "vitest";
import { topicsLabel } from "./labels.ts";

describe("topicsLabel", () => {
  it.each([
    [0, "0 тем"],
    [1, "1 тема"],
    [2, "2 темы"],
    [4, "4 темы"],
    [5, "5 тем"],
    [11, "11 тем"],
    [12, "12 тем"],
    [21, "21 тема"],
    [22, "22 темы"],
  ])("writes %i in the right Russian form", (count, label) => {
    expect(topicsLabel(count)).toBe(label);
  });
});
