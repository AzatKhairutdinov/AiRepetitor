import { describe, expect, it } from "vitest";
import { numberWords } from "./numberWords.ts";
import { phraseOf, saysPhrase } from "./spoken.ts";
import type { Word } from "./tasks.ts";

const says = (phrase: string, heard: string, language = "es") =>
  saysPhrase(phrase, heard, language);

describe("saysPhrase", () => {
  it("takes every word of the phrase in order and no other word", () => {
    expect(says("Conduzco despacio.", "conduzco despacio")).toBe(true);
    expect(says("Conduzco despacio.", "Yo conduzco despacio")).toBe(false);
    expect(says("Conduzco despacio.", "conduzco")).toBe(false);
    expect(says("Conduzco despacio.", "despacio conduzco")).toBe(false);
    expect(says("Conduzco despacio.", "conduzco lento")).toBe(false);
    expect(says("Conduzco despacio.", "")).toBe(false);
  });

  it("does not count capitals or punctuation", () => {
    expect(says("¿Dónde está la manta?", "dónde Está, la manta.")).toBe(true);
    expect(says("Où est-il ?", "où est-il", "fr")).toBe(true);
    expect(says("la grand-mère", "La grand mère.", "fr")).toBe(true);
  });

  it("keeps words apart that are not the same text", () => {
    expect(says("un libro", "una libro")).toBe(false);
    expect(says("¿Dónde?", "donde")).toBe(false);
  });

  it.each([
    ["es", "Tengo veintiún años.", "tengo 21 años"],
    ["es", "Tengo 35 años.", "tengo treinta y cinco años"],
    ["es", "Cuesta doscientas coronas.", "cuesta 200 coronas"],
    ["es", "en mil novecientos noventa", "en 1990"],
    ["sr", "Imam dvadeset pet godina.", "имам 25 година"],
    ["sr", "dve hiljade dinara", "2.000 динара"],
    ["en", "I am twenty-five.", "i am 25"],
    ["en", "in nineteen ninety", "in 1990"],
    ["en", "a hundred and five", "105"],
    ["de", "Ich bin einundzwanzig.", "ich bin 21"],
    ["de", "zweihundertdreißig Euro", "230 Euro"],
    ["fr", "quatre-vingt-dix-sept euros", "97 euros"],
    ["fr", "J'ai 71 ans.", "j’ai soixante et onze ans"],
    ["it", "Ho ventotto anni.", "ho 28 anni"],
    ["it", "duemila euro", "2000 euro"],
  ])("treats a number in words and in digits as equal (%s: %s)", (language, phrase, heard) => {
    expect(says(phrase, heard, language)).toBe(true);
    expect(says(heard, phrase, language)).toBe(true);
  });

  it("refuses another number", () => {
    expect(says("Tengo veinte años.", "tengo 21 años")).toBe(false);
    expect(says("treinta y cinco", "36")).toBe(false);
  });

  it("treats Latin and Cyrillic script of Serbian as equal", () => {
    expect(says("Ljubav i džemper.", "Љубав и џемпер", "sr")).toBe(true);
    expect(says("Хвала лепо", "hvala lepo", "sr")).toBe(true);
  });
});

describe("numberWords", () => {
  it("writes out every seventh number up to 9999 in each language without a gap", () => {
    for (const language of ["es", "sr", "en", "de", "fr", "it"]) {
      const says = numberWords(language);
      for (let n = 0; n <= 9999; n += 7) expect(says([], n)).toBe(false);
    }
  });

  it("starts and ends no number with its filler", () => {
    expect(numberWords("es")(["y", "tres"], 3)).toBe(false);
  });
});

describe("phraseOf", () => {
  const word = {
    word: "la manta",
    translation: "одеяло; плед",
    example: "La manta es roja.",
    exampleTranslation: "Одеяло красное.",
  } as Word;
  const ofWord = { phrase: "la manta", russian: "одеяло; плед", ofWord: true };

  it("takes the lesson example of 8 words or fewer, with its Russian", () => {
    expect(phraseOf(word)).toEqual({
      phrase: "La manta es roja.",
      russian: "Одеяло красное.",
      ofWord: false,
    });
  });

  it("takes the word with its article when the example is long, missing or has no Russian", () => {
    const long = "uno dos tres cuatro cinco seis siete ocho nueve";
    expect(phraseOf({ ...word, example: long })).toEqual(ofWord);
    expect(phraseOf({ ...word, example: undefined })).toEqual(ofWord);
    expect(phraseOf({ ...word, exampleTranslation: undefined })).toEqual(ofWord);
  });
});
