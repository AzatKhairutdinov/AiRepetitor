import { describe, expect, it } from "vitest";
import type { Digest, LanguageCode } from "../../../../../libs/contract/src/server/api.schemas.ts";
import {
  type ModelLessonWord,
  type ModelWord,
  cleanLessonWord,
  cleanWord,
  heardOnly,
} from "./wordFields.ts";

/** Lesson notes with the given words, rules, table rows and example phrases. */
const notes = ({
  words = [],
  rules = [],
  rows = [],
  examples = [],
}: {
  words?: string[];
  rules?: string[];
  rows?: string[][];
  examples?: string[];
}): Digest => ({
  about: "",
  map: [],
  blocks: [
    {
      id: "B1",
      title: "Правило",
      rules,
      table: {
        columns: ["Глагол", "Предлог"],
        rows: rows.map((row) => row.map((text) => ({ segments: [{ text, changed: false }] }))),
      },
      examples: examples.map((target) => ({ target, translation: "" })),
    },
  ],
  mistakes: [],
  words: words.map((word) => ({ word, translation: "" })),
});

const clean = (
  word: string,
  fields: Partial<ModelWord>,
  { language = "es", digest = notes({}) }: { language?: LanguageCode; digest?: Digest } = {},
) => cleanWord({ topic: "Дом", word, translation: "т", ...fields }, language, [digest]);

/** The article, preposition or example that is left. */
const article = (word: string, fields: Partial<ModelWord>, language?: LanguageCode) =>
  clean(word, fields, { language }).article;
const preposition = (
  word: string,
  given: string,
  digest: Digest,
  partOfSpeech?: ModelWord["partOfSpeech"],
  language?: LanguageCode,
) => clean(word, { preposition: given, partOfSpeech }, { language, digest }).preposition;
const example = (word: string, text: string, language?: LanguageCode) =>
  clean(word, { example: text }, { language }).example;

describe("the article of a new word", () => {
  it("goes when it is not an article of the language", () => {
    expect(clean("traer", { article: "de" })).toEqual({
      topic: "Дом",
      word: "traer",
      translation: "т",
    });
    expect(article("mesa", { article: "de", partOfSpeech: "noun" })).toBeUndefined();
  });

  it.each(["verb", "preposition", "adverb", "phrase", "adjective"] as const)(
    "goes from a %s",
    (partOfSpeech) => {
      expect(article("cerca", { article: "la", partOfSpeech })).toBeUndefined();
    },
  );

  it.each([
    ["es", "mesa", "la"],
    ["es", "estudiante", "el/la"],
    ["es", "gafas", "Las"],
    ["en", "table", "the"],
    ["de", "Tisch", "der"],
    ["fr", "ami", "l’"],
    ["fr", "eau", "de l'"],
    ["it", "amica", "un'"],
  ] as const)("stays on a noun: %s %s %s", (language, word, given) => {
    expect(article(word, { article: given, partOfSpeech: "noun" }, language)).toBe(given);
    // With no part of speech the word can be a noun.
    expect(article(word, { article: given }, language)).toBe(given);
  });

  it("goes from a Serbian word, and from a pair with a wrong part", () => {
    expect(article("sto", { article: "the", partOfSpeech: "noun" }, "sr")).toBeUndefined();
    expect(article("estudiante", { article: "el/de" })).toBeUndefined();
  });
});

/** Lesson notes whose only rule has a view outside a table. */
const scaleNotes = (form: string): Digest => {
  const digest = notes({});
  digest.blocks[0]!.view = { kind: "scale", scale: [{ form, caption: "всегда" }] };
  return digest;
};

describe("the preposition of a new word", () => {
  const given = notes({
    rules: ["Говорят «disfruto *de* la playa», «disfrutar de» — наслаждаться."],
  });

  it("stays when the rules give the word with it", () => {
    expect(preposition("disfrutar", "de", given, "verb")).toBe("de");
    expect(preposition("disfrutar", "de", given)).toBe("de");
  });

  it.each([
    ["the word list", notes({ words: ["soñar con"] }), "soñar", "con"],
    ["a table row", notes({ rows: [["soñar", "con"]] }), "soñar", "con"],
    ["a form of a rule view", scaleNotes("soñar con"), "soñar", "con"],
    ["a form with a mark", notes({ rules: ["sue**ñ**o → soñ*amos* con"] }), "soñar", "con"],
    ["a reflexive verb", notes({ rules: ["me alegro de"] }), "alegrarse", "de"],
  ])("stays when %s gives it", (_, digest, word, wanted) => {
    expect(preposition(word, wanted, digest, "verb")).toBe(wanted);
  });

  it("stays on a French verb that the notes give with an elided preposition", () => {
    const digest = notes({ rules: ["essayer d’ouvrir"] });
    expect(preposition("essayer", "de", digest, "verb", "fr")).toBe("de");
  });

  it("goes when the notes do not give the word with it", () => {
    expect(preposition("disfrutar", "de", notes({}), "verb")).toBeUndefined();
    // Another preposition, another word, another phrase of the line.
    expect(preposition("disfrutar", "con", given, "verb")).toBeUndefined();
    expect(preposition("pasear", "de", given, "verb")).toBeUndefined();
    expect(
      preposition("disfrutar", "de", notes({ rules: ["disfrutar, de nada"] }), "verb"),
    ).toBeUndefined();
  });

  it("goes when only an example has the word with it", () => {
    const digest = notes({ examples: ["He visitado a Ana."] });
    expect(preposition("visitar", "a", digest, "verb")).toBeUndefined();
  });

  it("goes when the word already holds it", () => {
    const digest = notes({ words: ["encima de"] });
    expect(preposition("encima de", "de", digest, "phrase")).toBeUndefined();
    expect(preposition("encima de", "de", digest)).toBeUndefined();
  });

  it("goes from a noun", () => {
    const digest = notes({ rules: ["la mesa de madera"] });
    expect(preposition("mesa", "de", digest, "noun")).toBeUndefined();
    // With no part of speech, the article tells the noun.
    expect(clean("mesa", { article: "la", preposition: "de" }, { digest })).toEqual({
      topic: "Дом",
      word: "mesa",
      translation: "т",
      article: "la",
    });
  });
});

describe("the example of a new word", () => {
  it.each([
    ["es", "visitar", "He visitado Madrid."],
    ["es", "cojín", "Hay dos cojines."],
    ["es", "hablar con", "Hablé ayer con Ana."],
    ["es", "levantarse", "Me levanto a las siete."],
    ["es", "la mesa", "Las mesas son nuevas."],
    ["es", "luz", "Hay dos luces."],
    ["es", "encima de", "El gato está encima del sofá."],
    ["es", "de", "La casa de Ana."],
    ["en", "look for", "I looked for my keys."],
    ["de", "sich freuen", "Ich freue mich."],
    ["fr", "l'ami", "Mon ami est là."],
    ["fr", "aujourd’hui", "Aujourd'hui, il pleut."],
    ["it", "alzarsi", "Mi alzo presto."],
    ["sr", "kuća", "Vidim kuću."],
  ] as const)("stays when it holds the word: %s %s", (language, word, text) => {
    expect(example(word, text, language)).toBe(text);
  });

  it.each([
    ["es", "tostadora", "La cama está al lado de la ventana."],
    ["es", "hablar con", "Vivo con Ana."],
    ["es", "ir", "Iré mañana."],
    ["es", "sol", "Estoy solo."],
    ["en", "car", "I need a card."],
    ["es", "par", "Es para ti."],
  ] as const)("goes when it does not hold the word: %s %s", (language, word, text) => {
    expect(example(word, text, language)).toBeUndefined();
  });
});

it("keeps the three fields of a word of a language with no rules", () => {
  const fields = { article: "o", preposition: "de", example: "Nada." };
  expect(clean("mesa", { ...fields, partOfSpeech: "verb" }, { language: "pt" })).toEqual({
    topic: "Дом",
    word: "mesa",
    translation: "т",
    ...fields,
  });
});

describe("a word of a lesson", () => {
  const lesson = (
    item: Partial<ModelLessonWord> & { word: string },
    sources: string[] = [],
    language: LanguageCode = "es",
    recordings: string[] = [],
    digest = notes({}),
  ) => {
    const files = [
      ...sources.map((text) => ({ fileName: "a.pdf", text })),
      ...recordings.map((text) => ({ fileName: "a.m4a", text, recording: true })),
    ];
    const texts = files.map((f) => f.text);
    const onlyHeard = heardOnly(language, files);
    return cleanLessonWord({ translation: "т", ...item }, language, digest, texts, onlyHeard);
  };
  const pedir = {
    word: "pedir",
    partOfSpeech: "verb" as const,
    form: "yo pido",
    used: "pido",
    example: "Siempre pido café.",
  };

  it("keeps an example of an irregular verb that holds a form of it", () => {
    expect(lesson(pedir, ["Siempre pido\ncafé."])).toEqual({
      word: "pedir",
      translation: "т",
      form: "yo pido",
      example: "Siempre pido café.",
    });
  });

  it("keeps a new short sentence that holds the word", () => {
    const example = "Siempre pido un café.";
    expect(lesson({ ...pedir, example }, ["Siempre pido café."]).example).toBe(example);
  });

  it("loses an example that does not hold the word", () => {
    const example = "La casa es grande.";
    expect(lesson({ ...pedir, example }, [example]).example).toBeUndefined();
  });

  const funcionar = { word: "funcionar", partOfSpeech: "verb" as const, form: "yo funciono" };
  const broken = "Las baterías no eran votos, no funcionan.";
  const recorded = `[00:12] ${broken}`;

  it.each([
    ["es", funcionar, broken, recorded],
    ["es", funcionar, broken, "[00:12] Las baterías no eran votos,\n\n[00:15] no funcionan."],
    ["es", { word: "producir", used: "produzco" }, "Produzco de Krasna.", "Produzco de Krasna."],
    ["sr", { word: "čitati" }, "Čitam knjigu.", "Читам књигу."],
    [
      "ja",
      { word: "食べる", form: "食べます" },
      "パンを食べます",
      "[1:02:03] 私はパンを食べます。",
    ],
  ] as const)(
    "loses an example that only a recording has: %s %o",
    (language, item, example, recording) => {
      expect(lesson({ ...item, example }, [], language, [recording]).example).toBeUndefined();
    },
  );

  it("loses an example of a recording that the «Конспект» repeats", () => {
    const rule = { id: "a", title: "Глаголы", rules: [broken], examples: [] };
    const digest = notes({ blocks: [rule] });
    const item = { ...funcionar, example: broken };
    expect(lesson(item, [], "es", [recorded], digest).example).toBeUndefined();
  });

  it.each([
    ["es", funcionar, broken, broken, recorded],
    ["sr", { word: "čitati" }, "Čitam knjigu.", "Читам књигу.", "Čitam knjigu."],
  ] as const)(
    "keeps an example that a written file has too: %s",
    (language, item, example, file, recording) => {
      expect(lesson({ ...item, example }, [file], language, [recording]).example).toBe(example);
    },
  );

  it("does not take a sentence cut across two paragraphs for one of a written file", () => {
    const file = "Las baterías no eran votos,\n\nno funcionan.";
    const item = { ...funcionar, example: broken };
    expect(lesson(item, [file], "es", [recorded]).example).toBeUndefined();
  });

  it("keeps a preposition that the files give after a form of the verb", () => {
    const item = { word: "soñar", partOfSpeech: "verb" as const, preposition: "con" };
    const source = ["Sueño con el mar."];
    expect(lesson({ ...item, used: "sueño" }, source).preposition).toBe("con");
    expect(lesson(item, source).preposition).toBeUndefined();
  });

  it.each([
    ["a regular verb has none", { partOfSpeech: "verb" as const }, ""],
    ["a noun has none", { partOfSpeech: "noun" as const, form: "yo mesa" }, ""],
    ["with no part of speech it is checked later", {}, undefined],
    ["a long answer is not a form", { form: "x".repeat(61) }, undefined],
  ])("stores the form: %s", (_, fields, form) => {
    expect(lesson({ word: "mesa", ...fields }).form).toBe(form);
  });
});
