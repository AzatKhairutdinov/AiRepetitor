import { describe, expect, it } from "vitest";
import { corner, quiet, today } from "./doodle-art.ts";

const day = new Date(2026, 11, 29, 9);
const nextDay = new Date(2026, 11, 30, 9);
/** The seed of a screen on a date, as `Doodles` makes it. */
const seed = (date: Date, screen: number) => today(date) * 61 + screen;

describe("today", () => {
  it("counts the days of the device, whatever the hour", () => {
    expect(today(new Date(2026, 11, 29, 23, 59))).toBe(today(day));
    expect(today(nextDay)).toBe(today(day) + 1);
  });
});

describe.each([
  ["the margin", (s: number) => quiet(30, s)],
  ["the narrow margin", (s: number) => quiet(30, s, 1)],
  ["the corner", (s: number) => [corner(s)]],
])("the drawing of %s", (_, draw) => {
  it("is the same for a screen all day", () => {
    expect(draw(seed(day, 1))).toEqual(draw(seed(day, 1)));
  });

  it("is another on the next day and on another screen", () => {
    expect(draw(seed(nextDay, 1))).not.toEqual(draw(seed(day, 1)));
    expect(draw(seed(day, 2))).not.toEqual(draw(seed(day, 1)));
  });
});

describe("the hatched squares of a narrow window", () => {
  it("keep every stroke inside its square of the sheet", () => {
    for (let screen = 1; screen <= 7; screen++) {
      const [squares] = quiet(30, seed(day, screen), 1);
      expect(squares).toMatchObject({ width: 24, height: 72 });
      for (const [, path] of squares!.art.matchAll(/ d="([^"]+)"/g)) {
        const numbers = path!.match(/-?[\d.]+/g)!.map(Number);
        const xs = numbers.filter((__, i) => i % 2 === 0);
        const ys = numbers.filter((__, i) => i % 2 === 1);
        expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
        expect(Math.max(...xs)).toBeLessThanOrEqual(24);
        expect(Math.floor(Math.min(...ys) / 24)).toBe(Math.floor(Math.max(...ys) / 24));
      }
    }
  });
});
