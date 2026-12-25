// The words of a lesson for «Словарь» (ADR 0033): what the word step asks for and what code does
// with no model. The step itself is tested with the upload of a Material.
import { describe, expect, it } from "vitest";
import type { Digest } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { embeddedPlaybook } from "../playbook/index.ts";
import { isBasicVerb } from "../../shared/basicVerbs.ts";
import { digestWords, wordsPrompt, wordsShape } from "./lessonWords.ts";
import { FIXED_TOPICS } from "../../shared/topics.ts";

const digest = (words: Digest["words"] = []): Digest => ({
  about: "Про дом.",
  map: [],
  blocks: [],
  mistakes: [],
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
    expect(system).not.toContain("{{");
    expect(user).toContain("# Конспект материала");
    expect(user).toContain("Pido pan.");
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

  it("writes Serbian words in Latin letters", () => {
    expect(digestWords(digest([word("кућа")]), "sr")).toEqual([
      { word: "kuća", translation: "перевод" },
    ]);
  });
});
