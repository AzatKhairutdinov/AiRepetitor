// The translation of a tapped word with a real D1: the test runs inside workerd
// (apps/api/vitest.config.ts). The model is faked.
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { modelCall, verbForm, wordTranslation } from "../../db/schema.ts";
import { TRANSLATE_FAILED, TRANSLATE_LIMIT } from "../../shared/reasons.ts";
import { addLine, addRule, db, env, fakeModel, model, seedLesson } from "./tappedLesson.ts";
import { DAY_LIMIT, translateWord } from "./wordTranslate.ts";

fakeModel();

const PONGO = {
  shown: "pongo",
  base: "ponerse",
  translation: "приняться, начать",
  formNote: "настоящее время, я",
};
const PHRASE = "Me pongo a leer";

beforeEach(() => {
  model.answer = PONGO;
});

type Ids = Awaited<ReturnType<typeof seedLesson>>;

const tap = (
  { userId, profileId, materialId }: Ids,
  phrase = PHRASE,
  position = 1,
  more: { translation?: string; topic?: string } = {},
) => translateWord(env, userId, profileId, { materialId, phrase, position, ...more });

const callsOf = ({ materialId }: Ids) =>
  db().select().from(modelCall).where(eq(modelCall.materialId, materialId));

/** `calls` calls of the model that the Profile made at that time. */
const called = ({ profileId, materialId }: Ids, calls: number, createdAt: Date) =>
  db()
    .insert(wordTranslation)
    .values({
      id: crypto.randomUUID(),
      profileId,
      materialId,
      phraseKey: `other ${createdAt.getTime()}`,
      wordPosition: 0,
      calls,
      createdAt,
    });

describe("the translation of a tapped word", () => {
  it("asks the model once for a word of a phrase, and records the cost of the call", async () => {
    const ids = await seedLesson();
    const first = await tap(ids, PHRASE, 1, { translation: "Принимаюсь читать", topic: "Чтение" });
    expect(first).toEqual({
      state: "translated",
      shown: "pongo",
      base: "ponerse",
      translation: "приняться, начать",
      formNote: "настоящее время, я",
      inDictionary: false,
    });
    // Spaces do not make another phrase.
    expect(await tap(ids, "Me  pongo a leer ")).toEqual(first);

    expect(model.requests).toHaveLength(1);
    for (const line of [
      "Тема урока: Чтение",
      `Строка: ${PHRASE}`,
      "Перевод строки: Принимаюсь читать",
      "Нажатое слово: «pongo»",
    ])
      expect(model.requests[0]).toContain(line);
    const calls = await callsOf(ids);
    expect(calls).toMatchObject([{ step: "translateWord" }]);
    expect(calls[0]!.costMicroUsd).toBeGreaterThan(0);
  });

  it("gives a pair its own answer, though «Словарь» has its first word", async () => {
    const ids = await seedLesson();
    await addLine(ids, { word: "dejar", translation: "оставлять", partOfSpeech: "verb" });
    model.answer = { shown: "Dejó de", base: "dejar de", translation: "перестать", pair: true };

    expect(await tap(ids, "Dejó de fumar", 0)).toMatchObject({
      shown: "Dejó de",
      base: "dejar de",
      translation: "перестать",
      inDictionary: false,
    });
  });

  it("shows the tapped word when the words of the model are not in the phrase", async () => {
    const ids = await seedLesson();
    model.answer = { ...PONGO, shown: "ponerse a" };
    expect(await tap(ids)).toMatchObject({ shown: "pongo" });
  });

  it("takes a word that stands alone from «Слова» or «Словарь», with no call", async () => {
    const ids = await seedLesson([{ word: "la ca*s*a", translation: "дом" }]);
    await addLine(ids, { word: "gato", article: "el", translation: "кот" });

    expect(await tap(ids, "la casa", 1)).toMatchObject({
      base: "casa",
      article: "la",
      translation: "дом",
    });
    expect(await tap(ids, "gato", 0)).toMatchObject({
      base: "gato",
      article: "el",
      translation: "кот",
      inDictionary: true,
    });
    expect(model.requests).toEqual([]);

    // A word that neither has, and a listed word with words beside it, go to the model.
    await tap(ids, "perro", 0);
    await tap(ids, "La casa es grande", 1);
    expect(model.requests).toHaveLength(2);
  });

  it("refuses a lesson or a rule of another user", async () => {
    const mine = await seedLesson();
    const other = await seedLesson();
    const entryId = await addRule(other.profileId, [other.materialId]);
    const request = { phrase: PHRASE, position: 1 };

    for (const [profileId, source] of [
      [mine.profileId, { materialId: other.materialId }],
      [mine.profileId, { entryId }],
      [other.profileId, { materialId: other.materialId }],
      [other.profileId, { entryId }],
    ] as const)
      expect(await translateWord(env, mine.userId, profileId, { ...request, ...source })).toBe(
        "notFound",
      );
    expect(model.requests).toEqual([]);
  });

  it(`calls the model for at most ${DAY_LIMIT} new words of a UTC day`, async () => {
    const ids = await seedLesson();
    await called(ids, DAY_LIMIT, new Date(Date.now() - 86_400_000));
    await called(ids, DAY_LIMIT - 1, new Date());
    expect(await tap(ids)).toMatchObject({ state: "translated" });

    expect(await tap(ids, "Me pongo a escribir")).toEqual({
      state: "limit",
      shown: "pongo",
      text: TRANSLATE_LIMIT,
    });
    // A stored answer needs no call, and «Словарь» gives the usual meaning.
    expect(await tap(ids)).toMatchObject({ state: "translated" });
    await addLine(ids, { word: "pongo", translation: "кладу" });
    expect(await tap(ids, "Me pongo a escribir")).toMatchObject({
      state: "usual",
      translation: "кладу",
    });
    expect(model.requests).toHaveLength(1);
  });

  it("says that it failed when the model does not answer, and asks again later", async () => {
    const ids = await seedLesson();
    model.down = true;
    expect(await tap(ids)).toEqual({ state: "failed", shown: "pongo", text: TRANSLATE_FAILED });

    model.down = false;
    expect(await tap(ids)).toMatchObject({ state: "translated", base: "ponerse" });
    expect(model.requests).toHaveLength(2);
    // The provider may bill the call that gave nothing.
    expect(await callsOf(ids)).toHaveLength(2);
  });

  it("shows the usual meaning of a verb of «Словарь» for its form", async () => {
    const ids = await seedLesson();
    await addLine(ids, { word: "poner", translation: "класть", partOfSpeech: "verb" });
    await db()
      .insert(verbForm)
      .values({
        id: crypto.randomUUID(),
        language: "es",
        verb: "poner",
        meaning: "",
        state: "ready",
        forms: { present: ["pongo", "pones"] },
        source: "wiktionary",
        triedAt: new Date(),
      });
    model.down = true;

    expect(await tap(ids)).toMatchObject({ state: "usual", base: "poner", translation: "класть" });
  });
});
