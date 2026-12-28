import { describe, expect, it } from "vitest";
import { topicOnScreen } from "./topicScroll.ts";

describe("topicOnScreen", () => {
  it("is the first topic at the top of the page", () => {
    expect(topicOnScreen([400, 900, 1400], 800, false)).toBe(0);
  });

  it("is the last topic that passed the line under the menu", () => {
    expect(topicOnScreen([-600, 120, 700], 800, false)).toBe(1);
    expect(topicOnScreen([-600, 201, 700], 800, false)).toBe(0);
  });

  it("is the last topic in the window at the end of the page", () => {
    expect(topicOnScreen([-600, 120, 700], 800, true)).toBe(2);
  });
});
