import { describe, expect, it } from "vitest";
import { breakDue, createClock } from "./clock.ts";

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

  it("stands still during a break, also when the screen is hidden and shown again", () => {
    let now = 0;
    const clock = createClock(() => now);
    clock.show();
    now = 10_000;
    clock.pause();
    now = 60_000;
    expect(clock.seconds()).toBe(10);

    clock.hide();
    clock.show();
    now = 90_000;
    expect(clock.seconds()).toBe(10);

    clock.resume();
    now = 95_000;
    expect(clock.seconds()).toBe(15);

    // The break ends on a hidden screen: the time goes on when the screen is back.
    clock.pause();
    clock.hide();
    clock.resume();
    now = 200_000;
    expect(clock.seconds()).toBe(15);
    clock.show();
    now = 201_000;
    expect(clock.seconds()).toBe(16);
  });
});

describe("the break of a session", () => {
  it("is due at the middle of 60 minutes, and never in 10 or 30 minutes", () => {
    expect(breakDue(60, 30 * 60 - 1)).toBe(false);
    expect(breakDue(60, 30 * 60)).toBe(true);
    expect(breakDue(10, 10 * 60)).toBe(false);
    expect(breakDue(30, 30 * 60)).toBe(false);
  });
});
