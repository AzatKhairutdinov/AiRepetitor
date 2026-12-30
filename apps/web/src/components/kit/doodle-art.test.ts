import { describe, expect, it } from "vitest";
import {
  compose,
  corner,
  type Doodle,
  handDrawn,
  hatching,
  quiet,
  startPatch,
  today,
} from "./doodle-art.ts";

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
  ["the strip of the entry", (s: number) => compose(s)],
  ["the hatching of a sheet that waits", (s: number) => hatching(s, 17)],
  ["the patch of the start page", (s: number) => [startPatch(s)]],
])("the drawing of %s", (_, draw) => {
  it("is the same for a screen all day", () => {
    expect(draw(seed(day, 1))).toEqual(draw(seed(day, 1)));
  });

  it("is another on the next day and on another screen", () => {
    expect(draw(seed(nextDay, 1))).not.toEqual(draw(seed(day, 1)));
    expect(draw(seed(day, 2))).not.toEqual(draw(seed(day, 1)));
  });
});

/** The points of every stroke of a drawing, as `x` and `y` apart. */
const strokes = (doodle: Doodle) =>
  [...doodle.art.matchAll(/ d="([^"]+)"/g)].map(([, path]) => {
    const numbers = path!.match(/-?[\d.]+/g)!.map(Number);
    return {
      xs: numbers.filter((_, i) => i % 2 === 0),
      ys: numbers.filter((_, i) => i % 2 === 1),
    };
  });

describe("the patch of the start page", () => {
  /** The squares of the sheet the patch hatches: each stroke stays in one of them. */
  const squares = (s: number) =>
    strokes(startPatch(s)).map(({ xs, ys }) => {
      const column = Math.floor(Math.min(...xs) / 24);
      const row = Math.floor(Math.min(...ys) / 24);
      expect(Math.floor(Math.max(...xs) / 24)).toBe(column);
      expect(Math.floor(Math.max(...ys) / 24)).toBe(row);
      return { column, row };
    });

  it("hatches whole squares of 7 by 5, ragged at the left and straight at the right", () => {
    for (const s of month) {
      expect(startPatch(s)).toMatchObject({ width: 7 * 24, height: 5 * 24 });
      const all = squares(s);
      const rows = [...new Set(all.map(({ row }) => row))];
      expect(rows[0]).toBe(0);
      expect(Math.max(...rows)).toBeLessThan(5);
      const inRow = rows.map((row) => all.filter((q) => q.row === row).map((q) => q.column));
      // One weave of four is a checkerboard: it leaves every other square of a row empty.
      const gap = s % 4 === 3 ? 1 : 0;
      for (const columns of inRow) expect(Math.max(...columns)).toBeGreaterThanOrEqual(6 - gap);
      const left = inRow.map((columns) => Math.min(...columns));
      expect(left[0]).toBeLessThanOrEqual(gap);
      left.slice(1).forEach((column, i) => expect(column).toBeGreaterThanOrEqual(left[i]! - gap));
    }
  });

  it("is another patch on each day of a month", () => {
    expect(new Set(month.map((s) => startPatch(s).art)).size).toBe(month.length);
  });
});

describe("the hatched squares of a narrow window", () => {
  it("keep every stroke inside its square of the sheet", () => {
    for (let screen = 1; screen <= 7; screen++) {
      const [squares] = quiet(30, seed(day, screen), 1);
      expect(squares).toMatchObject({ width: 24, height: 72 });
      for (const { xs, ys } of strokes(squares!)) {
        expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
        expect(Math.max(...xs)).toBeLessThanOrEqual(24);
        expect(Math.floor(Math.min(...ys) / 24)).toBe(Math.floor(Math.max(...ys) / 24));
      }
    }
  });
});

/** A month of days from the first day of the tests. */
const month = Array.from({ length: 31 }, (_, i) => seed(new Date(2026, 11, 29 + i), 8));

describe("the strip of the entry", () => {
  it("stacks a patch, loops and up to three figures with an empty square between two", () => {
    for (const s of month) {
      const doodles = compose(s).sort((a, b) => a.y - b.y);
      expect(doodles.length).toBeGreaterThanOrEqual(3);
      expect(doodles.length).toBeLessThanOrEqual(5);
      for (const [i, doodle] of doodles.entries()) {
        expect(doodle).toMatchObject({ x: 0, width: 48 });
        expect(doodle.y + doodle.height).toBeLessThanOrEqual(22 * 24);
        const next = doodles[i + 1];
        // The box of the patch is 4 rows tall, also when its last rows are empty.
        if (next && doodle.y !== 24)
          expect(next.y).toBeGreaterThanOrEqual(doodle.y + doodle.height + 24);
      }
    }
  });
});

describe("the hatching of a sheet that waits", () => {
  it("goes row by row through 14 rows, with an uneven right edge", () => {
    const squares = hatching(month[0]!, 17);
    expect(squares.map((q) => q.y * 17 + q.x)).toEqual(
      squares.map((q) => q.y * 17 + q.x).sort((a, b) => a - b),
    );
    const ends = Array.from({ length: 14 }, (_, row) =>
      Math.max(...squares.filter((q) => q.y === row * 24).map((q) => q.x + q.width)),
    );
    expect(Math.min(...ends)).toBeGreaterThanOrEqual(15 * 24);
    expect(Math.max(...ends)).toBeLessThanOrEqual(17 * 24);
    expect(new Set(ends).size).toBeGreaterThan(1);
  });

  it("keeps every stroke inside its square of the sheet", () => {
    for (const s of month)
      for (const square of hatching(s, 12))
        for (const { xs, ys } of strokes(square)) {
          expect(Math.min(...xs, ...ys)).toBeGreaterThanOrEqual(0);
          expect(Math.max(...xs, ...ys)).toBeLessThanOrEqual(24);
        }
  });

  it("has no square where the sheet has no free column", () => {
    expect(hatching(month[0]!, 0)).toEqual([]);
  });
});

describe("a shape by the hand", () => {
  const box = "M0 0h40v40h-40z";

  it("is the same for one shape and take, and another for the next take", () => {
    expect(handDrawn(box)).toEqual(handDrawn(box));
    expect(handDrawn(box, 1)).not.toEqual(handDrawn(box));
  });

  it("draws each side of a box past its sharp corners, over a closed filling", () => {
    const { line, fill } = handDrawn(box);
    expect(line.match(/M/g)).toHaveLength(4);
    expect(fill).toMatch(/^M[^M]+Z$/);
  });

  it("goes along a smooth curve in one stroke", () => {
    expect(handDrawn("M0 0Q50-20 100 0T200 0").line.match(/M/g)).toHaveLength(1);
  });

  it("refuses a command that it does not know", () => {
    expect(() => handDrawn("M0 0C1 1 2 2 3 3")).toThrow("does not know the command C");
  });
});
