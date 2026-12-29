// The words of a lesson for «Словарь» (ADR 0033, 0059): what the word step asks for and what code
// does with no model. The step itself is tested with the upload of a Material.
import { describe, expect, it } from "vitest";
import type { Digest } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { embeddedPlaybook } from "../playbook/index.ts";
import { isBasicVerb } from "../../shared/basicVerbs.ts";
import { MAX_NEW_WORDS, digestWords, newWords, wordsPrompt, wordsShape } from "./lessonWords.ts";
import { FIXED_TOPICS } from "../../shared/topics.ts";

const digest = (words: Digest["words"] = []): Digest => ({
  about: "Про дом.",
  map: [],
  blocks: [],
  words,
});
const word = (written: string, translation = "перевод") => ({ word: written, translation });

describe("the instructions of the word step", () => {
  it("name every fixed Topic", () => {
    const instructions = embeddedPlaybook().file("content/tutor/words.md");
    for (const { title } of FIXED_TOPICS) expect(instructions).toContain(`«${title}»`);
  });

  it("give the Tutor the language, the simplest verbs and the lesson", () => {
    const { system, user } = wordsPrompt("es", digest(), [
      { fileName: "urok.pdf", text: "Pido pan." },
    ]);
    expect(system).toContain("estar, haber, tener");
    expect(system).toContain("## Местные варианты языка");
    expect(system).not.toContain("{{");
    expect(user).toContain("# Конспект материала");
    expect(user).toContain("Pido pan.");
    expect(user).toContain("Дайте только слова из раздела «Слова» Конспекта");
  });

  it("set the limit and the order of the words", () => {
    const instructions = embeddedPlaybook().file("content/tutor/words.md");
    expect(instructions).toContain(`Не больше ${MAX_NEW_WORDS} новых слов`);
    const order = ["преподаватель перевёл", "Полезные глаголы", "Слова темы", "спросил Ученик"];
    const places = order.map((part) => instructions.indexOf(part));
    expect(places).not.toContain(-1);
    expect(places).toEqual(places.toSorted((a, b) => a - b));
    for (const left of ["Редкие слова", "«parecido»", "«vestirse»", "«en casa»", "месяцы"])
      expect(instructions).toContain(left);
  });

  it("read a Topic outside the list as none, and keep the other words", () => {
    const words = ["Дом и быт", "Мебель", null].map((topic) => ({ topic, ...word("mesa") }));
    const answer = wordsShape.read(JSON.stringify({ words }));
    if (!answer.ok) throw new Error(answer.errors.join("; "));
    expect(answer.value.words.map((w) => w.topic)).toEqual(["Дом и быт", undefined, undefined]);
  });
});

describe("the simplest verbs", () => {
  it.each([
    ["es", "estar"],
    ["es", "Tener"],
    ["en", "to be"],
    ["sr", "бити"],
    ["ja", "する"],
  ] as const)("hold %s %s", (language, verb) => {
    expect(isBasicVerb(verb, language)).toBe(true);
  });

  it.each([
    ["es", "pedir"],
    ["es", "dormir"],
    ["es", "tener que"],
    ["en", "become"],
  ] as const)("do not hold %s %s", (language, verb) => {
    expect(isBasicVerb(verb, language)).toBe(false);
  });
});

describe("digestWords", () => {
  it("gives the words of the «Конспект» with their article, each once", () => {
    const listed = [word("la me*s*a"), word("mesa"), word("tener que"), word("estar"), word(" ")];
    expect(digestWords(digest(listed), "es")).toEqual([
      { word: "mesa", article: "la", translation: "перевод" },
      { word: "tener que", translation: "перевод" },
    ]);
  });

  it("keeps the caption and the group of a word", () => {
    const listed = [{ ...word("soñar"), note: "мечтать о", group: { verb: true } }];
    expect(digestWords(digest(listed), "es")).toEqual(listed);
  });

  it("writes Serbian words in Latin letters", () => {
    expect(digestWords(digest([word("кућа")]), "sr")).toEqual([
      { word: "kuća", translation: "перевод" },
    ]);
  });
});

describe("newWords", () => {
  const given = (count: number) =>
    Array.from({ length: count }, (_, i) => ({ word: `palabra${i}`, translation: "слово" }));

  it("keeps the first 50 words in the order given", () => {
    expect(newWords(given(60), new Set()).words).toEqual(given(50));
  });

  it("does not fill a short list up", () => {
    expect(newWords(given(3), new Set()).words).toEqual(given(3));
  });

  it("gives no place among the 50 to a known word, and names it", () => {
    const { words, used } = newWords(
      [{ word: "La Mesa", article: "la", translation: "стол" }, ...given(50)],
      new Set(["mesa"]),
    );
    expect(words).toEqual(given(50));
    expect([...used]).toEqual(["mesa"]);
  });

  it("adds no second line for a pair that «Словарь» holds", () => {
    const dejar = { word: "dejar", preposition: "de", translation: "перестать" };
    const held = newWords([dejar], new Set(["dejar", "dejar de"]));
    expect(held.words).toEqual([]);
    expect([...held.used]).toEqual(["dejar de"]);
    // With no line for the pair, the word and its preposition are the line of the word.
    expect([...newWords([dejar], new Set(["dejar"])).used]).toEqual(["dejar"]);
  });
});
