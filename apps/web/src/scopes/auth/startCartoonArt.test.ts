import { describe, expect, it } from "vitest";
import { CARTOON_END, cartoonFrame, drawCartoon } from "./startCartoonArt.ts";

/** A moment of each part of the story: the lesson, the tangle, the notebook and the end. */
const MOMENTS = [0, 1, 2.5, 4, 5.8, 6.4, 8, CARTOON_END];

describe("the cartoon of the start page", () => {
  it("is one picture for one moment, 12 pictures a second", () => {
    expect(drawCartoon(4)).toBe(drawCartoon(4));
    expect(drawCartoon(4)).toBe(drawCartoon(4.01));
    expect(cartoonFrame(CARTOON_END)).toBe(CARTOON_END);
    expect(new Set(MOMENTS.map(drawCartoon)).size).toBe(MOMENTS.length);
  });

  it("holds no letters", () => {
    for (const picture of MOMENTS.map(drawCartoon)) expect(picture).not.toMatch(/<text/);
  });

  it("opens the notebook with the sign of the app after the tangle", () => {
    expect(drawCartoon(4)).not.toContain("<image");
    expect(drawCartoon(5.8)).toContain("<image");
  });
});
