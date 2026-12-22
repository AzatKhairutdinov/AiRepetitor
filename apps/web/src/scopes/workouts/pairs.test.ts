import { describe, expect, it } from "vitest";
import { type Pairing, type Side, tapPair } from "./pairs.ts";

const taps = (...all: [Side, number][]) =>
  all.reduce<Pairing>((state, [side, index]) => tapPair(state, side, index), { pairs: {} });

describe("«Найди пары»", () => {
  it("pairs a word and a translation, tapped in either order", () => {
    expect(taps(["word", 0], ["translation", 2])).toEqual({ pairs: { 0: 2 } });
    expect(taps(["translation", 2], ["word", 0])).toEqual({ pairs: { 0: 2 } });
  });

  it("moves the pick to the last tap on one side, and drops it on a second tap", () => {
    expect(taps(["word", 0], ["word", 1]).picked).toEqual({ side: "word", index: 1 });
    expect(taps(["word", 1], ["word", 1])).toEqual({ pairs: {}, picked: undefined });
  });

  it("takes a pair apart by a tap on one of its two", () => {
    const paired: [Side, number][] = [
      ["word", 0],
      ["translation", 2],
    ];
    expect(taps(...paired, ["word", 0])).toEqual({ pairs: {}, picked: { side: "word", index: 0 } });
    expect(taps(...paired, ["translation", 2], ["word", 1])).toEqual({ pairs: { 1: 2 } });
  });
});
