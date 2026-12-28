import { describe, expect, it } from "vitest";

import { wholeWord } from "./wholeWord.ts";

describe("wholeWord", () => {
  it.each([
    ["a later word", "La casa, el cas.", "cas", 12, "cas"],
    ["another case and a split accent", "Été chaud", "été", 0, "Été"],
    ["a place that starts inside a refused one", "xa a a", "a a", 3, "a a"],
    ["a word with a sign of an expression", "Est-ce (ça)?", "(ça)", 7, "(ça)"],
  ])("finds %s", (_, text, word, index, found) => {
    expect(wholeWord(text, word)).toMatchObject({ index, 0: found });
  });

  it.each([
    ["a longer word", "casado", "casa"],
    ["a word before a digit", "a1", "a"],
    ["a word after a letter outside the basic plane", "\u{1D400}a", "a"],
    ["no such word", "el perro", "gato"],
  ])("finds nothing in %s", (_, text, word) => {
    expect(wholeWord(text, word)).toBeNull();
  });
});
