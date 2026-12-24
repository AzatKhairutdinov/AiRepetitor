import { describe, expect, it } from "vitest";
import { FIXED_TOPICS, UNSORTED_TOPIC } from "../../apps/api/src/scopes/textbook/index.ts";
import { mismatches } from "./mismatches.ts";
import { LESSONS, type Lesson } from "./words.ts";

describe("the word set of «Словарь»", () => {
  it("has words for Spanish, Serbian, English, German and French, each word once", () => {
    expect(LESSONS.map((l) => l.language)).toEqual(["es", "sr", "en", "de", "fr"]);
    for (const { words } of LESSONS)
      expect(new Set(words.map(([word]) => word.toLowerCase())).size).toBe(words.length);
  });

  it("accepts only fixed Topics and «Разобрать»", () => {
    const titles = [...FIXED_TOPICS, UNSORTED_TOPIC].map((t) => t.title);
    for (const [, , ...accepted] of LESSONS.flatMap((l) => l.words)) {
      expect(accepted).not.toEqual([]);
      for (const topic of accepted) expect(titles).toContain(topic);
    }
  });
});

describe("mismatches", () => {
  const lesson: Lesson = {
    language: "es",
    about: "Урок о доме.",
    words: [
      ["mesa", "стол", "Дом и быт"],
      ["tinte", "краска", "Здоровье и уход", "Разобрать"],
      ["entre", "между", "Место и движение"],
      ["horno", "духовка", "Еда и кухня"],
    ],
  };

  it("lists each word whose Topic is not accepted or that the answer lacks", () => {
    const answered = [
      { word: "la mesa", article: "la", translation: "стол", topic: "Дом и быт" },
      // No Topic is «Разобрать».
      { word: "tinte", translation: "краска" },
      { word: "Entre", translation: "между" },
    ];
    expect(mismatches(lesson, answered)).toEqual([
      "entre: «Разобрать», ждали «Место и движение»",
      "horno: нет в ответе, ждали «Еда и кухня»",
    ]);
  });
});
