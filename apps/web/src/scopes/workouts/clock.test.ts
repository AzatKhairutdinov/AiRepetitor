import { describe, expect, it } from "vitest";
import { createClock } from "./clock.ts";

describe("the clock of a session", () => {
  it("counts only the time the screen is visible", () => {
    let now = 0;
    const clock = createClock(() => now);
    now = 5_000;
    expect(clock.seconds()).toBe(0);

    clock.show();
    now = 15_000;
    // Shown twice in a row: the time is counted once.
    clock.show();
    expect(clock.seconds()).toBe(10);

    clock.hide();
    now = 100_000;
    clock.hide();
    expect(clock.seconds()).toBe(10);

    clock.show();
    now = 102_500;
    expect(clock.seconds()).toBe(12);
  });
});
