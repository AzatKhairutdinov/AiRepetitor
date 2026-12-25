import { describe, expect, it } from "vitest";
import { numberWords } from "./numberWords.ts";
import { phraseOf, spokenWords } from "./spoken.ts";
import type { Word } from "./tasks.ts";

/** The words of the phrase that are not in the heard text. */
const missing = (phrase: string, heard: string, language = "es") =>
  spokenWords(phrase, heard, language)
    .filter((w) => !w.found)
    .map((w) => w.word);

describe("spokenWords", () => {
  it("marks each word of the phrase as found or missing, in order", () => {
    expect(spokenWords("La manta es roja.", "la manta roja", "es")).toEqual([
      { word: "La", found: true },
      { word: "manta", found: true },
      { word: "es", found: false },
      { word: "roja.", found: true },
    ]);
  });

  it("does not count capitals, punctuation or extra words", () => {
    expect(missing("¿Dónde está la manta?", "DONDE, esta")).toEqual([
      "¿Dónde",
      "está",
      "la",
      "manta?",
    ]);
    expect(missing("¿Dónde está la manta?", "eh... dónde Está, la manta. Sí")).toEqual([]);
    expect(missing("Où est-il ?", "où est-il", "fr")).toEqual([]);
    expect(missing("la grand-mère", "La grand mère.", "fr")).toEqual([]);
  });

  it("takes the words only in their order", () => {
    expect(missing("la manta", "manta la")).toEqual(["la"]);
  });

  it("keeps words apart that are not the same text", () => {
    expect(missing("un libro", "una libro")).toEqual(["un"]);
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
    expect(missing(phrase, heard, language)).toEqual([]);
    expect(missing(heard, phrase, language)).toEqual([]);
  });

  it("finds another number as missing", () => {
    expect(missing("Tengo veinte años.", "tengo 21 años")).toEqual(["veinte"]);
    expect(missing("treinta y cinco", "36")).toEqual(["treinta", "y", "cinco"]);
  });

  it("treats Latin and Cyrillic script of Serbian as equal", () => {
    expect(missing("Ljubav i džemper.", "Љубав и џемпер", "sr")).toEqual([]);
    expect(missing("Хвала лепо", "hvala lepo", "sr")).toEqual([]);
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
  const word = { word: "la manta", example: "La manta es roja." } as Word;

  it("takes the lesson example of 8 words or fewer", () => {
    expect(phraseOf(word)).toBe("La manta es roja.");
  });

  it("takes the word with its article when the example is long or missing", () => {
    expect(phraseOf({ ...word, example: "uno dos tres cuatro cinco seis siete ocho nueve" })).toBe(
      "la manta",
    );
    expect(phraseOf({ ...word, example: undefined })).toBe("la manta");
  });
});
