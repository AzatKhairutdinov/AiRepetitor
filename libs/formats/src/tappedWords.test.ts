import { describe, expect, it } from "vitest";
import { MAX_PHRASE, lineWords, phraseAt } from "./tappedWords.ts";

const words = (line: string) => lineWords(line).map((w) => w.word);

describe("lineWords", () => {
  it("finds the words of Latin letters only", () => {
    expect(words("ponerse + a + действие — L'été, 2 ex-novios!")).toEqual([
      "ponerse",
      "a",
      "L'été",
      "ex-novios",
    ]);
    expect(words("Только русский текст.")).toEqual([]);
  });
});

describe("phraseAt", () => {
  it("keeps a short line whole", () => {
    expect(phraseAt("Dejé de fumar.", 1)).toEqual({ phrase: "Dejé de fumar.", position: 1 });
  });

  it("takes the sentence of the word from a long line", () => {
    const line = `${"Hola. ".repeat(100)}Dejé de fumar. ${"Adiós. ".repeat(20)}`;
    expect(phraseAt(line, 101)).toEqual({ phrase: "Dejé de fumar.", position: 1 });
  });

  it("keeps every end mark of the sentence", () => {
    const line = `${"Hola?! ".repeat(100)}Dejé de fumar... ${"Adiós. ".repeat(20)}`;
    expect(phraseAt(line, 101)).toEqual({ phrase: "Dejé de fumar...", position: 1 });
  });

  it("cuts a long sentence between words around the word", () => {
    const line = `${"uno ".repeat(200)}dos ${"tres ".repeat(200)}`;
    const { phrase, position } = phraseAt(line, 200);
    expect(phrase.length).toBeLessThanOrEqual(MAX_PHRASE);
    expect(words(phrase)[position]).toBe("dos");
    expect(words(phrase)).not.toContain("un");
  });
});
