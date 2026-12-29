// The copy of a class lesson in the notebook of a member, and what stays of it after the removal,
// with a real D1: the test runs inside workerd (apps/api/vitest.config.ts). The model is faked.
import { and, eq, inArray } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  classroom,
  dictionaryWord,
  dictionaryWordSource,
  material,
  ruleProgress,
  textbookAngle,
  textbookEntry,
  textbookEntrySource,
  textbookLink,
  textbookTopic,
  user,
  wordProgress,
} from "../../db/schema.ts";
import { TRANSLATE_CLOSED } from "../../shared/reasons.ts";
import { createMaterial, getMaterial } from "../intake/index.ts";
import { deleteMaterial } from "../lifecycle/index.ts";
import { createProfile, openClassProfile, releaseClassProfile } from "../profiles/index.ts";
import {
  addDictionaryWord,
  checkRule,
  copyLessonContent,
  getTextbook,
  moveDictionaryWord,
  setDictionaryWordKnown,
  translateWord,
  updateLessonCopies,
  writePartsOfSpeech,
  writeRuleTenses,
} from "./index.ts";
import {
  addLesson,
  addLine,
  addRule,
  db,
  env,
  fakeModel,
  linesOf,
  model,
  seedLesson,
} from "./tappedLesson.ts";

fakeModel();

const noHelp = () => [];
const PHRASE = "Me pongo a leer";

/** Runs a step as the Workflow does, once. */
const step = {
  do: ((_name: string, a: unknown, b?: () => unknown) => (b ?? (a as () => unknown))()) as never,
};

const addUser = async () => {
  const id = crypto.randomUUID();
  await db()
    .insert(user)
    .values({ id, name: "Ученик", email: `${id}@example.com` });
  return id;
};

/**
 * A lesson of a class with two rules and two words, and its copy in the notebook of a member: the
 * lesson only, its rules and words not yet.
 */
async function classLesson() {
  const tutorId = await addUser();
  const userId = await addUser();
  const classroomId = crypto.randomUUID();
  await db()
    .insert(classroom)
    .values({ id: classroomId, tutorId, name: "Вторник", language: "es" });
  const source = (await openClassProfile(env, tutorId, classroomId))!.id;
  const profileId = (await openClassProfile(env, userId, classroomId))!.id;

  const lesson = await addLesson(source);
  const rule = await addRule(source, [lesson]);
  const other = await addRule(source, [lesson]);
  await db()
    .insert(textbookAngle)
    .values({ entryId: rule, materialId: lesson, heading: "Как", text: "Так." });
  await db().insert(textbookLink).values({ entryId: rule, seeAlsoId: other });
  const ids = { profileId: source, materialId: lesson };
  const casa = await addLine(ids, { word: "casa", article: "la", translation: "дом" });
  const mesa = await addLine(ids, { word: "mesa", article: "la", translation: "стол" });

  const copy = await addLesson(profileId);
  await db().update(material).set({ originId: lesson }).where(eq(material.id, copy));
  return { userId, classroomId, source, profileId, lesson, copy, rule, other, casa, mesa };
}

/** The same with the rules and words copied. */
async function copiedLesson() {
  const ids = await classLesson();
  await copyLessonContent(env, ids.copy, noHelp);
  return ids;
}

const rulesOf = (profileId: string) =>
  db()
    .select({ entry: textbookEntry, topic: textbookTopic })
    .from(textbookEntry)
    .innerJoin(textbookTopic, eq(textbookTopic.id, textbookEntry.topicId))
    .where(eq(textbookTopic.profileId, profileId));

/** The copy of a rule of the class in a notebook. */
const copyOf = async (profileId: string, ruleId: string) =>
  (await rulesOf(profileId)).find((r) => r.entry.originId === ruleId)!.entry;

const wordOf = async (profileId: string, wordId: string) =>
  (await linesOf(profileId)).find((w) => w.originId === wordId);

const shownRules = async (userId: string, profileId: string) =>
  (await getTextbook(env, userId, profileId))!.sections.flatMap((s) =>
    s.topics.flatMap((t) => t.entries),
  );

describe("the copy of a class lesson", () => {
  it("links each copied rule and word to its source, with no call of a model", async () => {
    const ids = await copiedLesson();

    const rules = await rulesOf(ids.profileId);
    expect(rules.map((r) => r.entry.originId).sort()).toEqual([ids.rule, ids.other].sort());
    expect(rules.every((r) => r.topic.originId)).toBe(true);
    const rule = (await copyOf(ids.profileId, ids.rule)).id;
    const other = (await copyOf(ids.profileId, ids.other)).id;
    expect(
      await db().select().from(textbookEntrySource).where(eq(textbookEntrySource.entryId, rule)),
    ).toEqual([{ entryId: rule, materialId: ids.copy }]);
    expect(
      await db().select().from(textbookAngle).where(eq(textbookAngle.entryId, rule)),
    ).toMatchObject([{ materialId: ids.copy, heading: "Как" }]);
    expect(await db().select().from(textbookLink).where(eq(textbookLink.entryId, rule))).toEqual([
      { entryId: rule, seeAlsoId: other },
    ]);

    const casa = (await wordOf(ids.profileId, ids.casa))!;
    expect(casa).toMatchObject({ word: "casa", article: "la", translation: "дом" });
    expect(
      await db()
        .select()
        .from(dictionaryWordSource)
        .where(eq(dictionaryWordSource.wordId, casa.id)),
    ).toEqual([{ wordId: casa.id, materialId: ids.copy }]);
    expect(model.requests).toHaveLength(0);
  });

  it("takes a correction of the source into the copy, and keeps the progress", async () => {
    const ids = await copiedLesson();
    const rule = (await copyOf(ids.profileId, ids.rule)).id;
    const casa = (await wordOf(ids.profileId, ids.casa))!.id;
    await db().insert(ruleProgress).values({ entryId: rule, intervalStep: 2 });
    await db().insert(wordProgress).values({ wordId: casa, level: "write" });

    await db()
      .update(textbookEntry)
      .set({ rule: '["Новое."]', mistakeName: "Путает por и para" })
      .where(eq(textbookEntry.id, ids.rule));
    await db()
      .update(dictionaryWord)
      .set({ word: "caza", wordKey: "caza", translation: "охота" })
      .where(eq(dictionaryWord.id, ids.casa));
    // The correction takes a rule and a word out of the lesson.
    await db().delete(textbookEntry).where(eq(textbookEntry.id, ids.other));
    await db().delete(dictionaryWord).where(eq(dictionaryWord.id, ids.mesa));
    await updateLessonCopies(env, ids.lesson, noHelp);

    expect(await rulesOf(ids.profileId)).toMatchObject([
      { entry: { id: rule, rule: '["Новое."]', mistakeName: "Путает por и para" } },
    ]);
    expect(await linesOf(ids.profileId)).toMatchObject([
      { id: casa, word: "caza", translation: "охота" },
    ]);
    expect(
      await db().select().from(ruleProgress).where(eq(ruleProgress.entryId, rule)),
    ).toMatchObject([{ intervalStep: 2 }]);
    expect(
      await db().select().from(wordProgress).where(eq(wordProgress.wordId, casa)),
    ).toMatchObject([{ level: "write" }]);
    expect(model.requests).toHaveLength(0);
  });
});

describe("a class lesson after the removal", () => {
  const removed = async () => {
    const ids = await copiedLesson();
    await releaseClassProfile(env, ids.userId, ids.classroomId);
    return ids;
  };
  const tap = (
    { userId, profileId }: { userId: string; profileId: string },
    materialId: string,
    phrase = PHRASE,
  ) => translateWord(env, userId, profileId, { materialId, phrase, position: 1 });

  it("gives a tapped word only a translation that the app has, with no call of a model", async () => {
    const ids = await removed();

    expect(await tap(ids, ids.copy, "Mi casa es grande")).toMatchObject({
      state: "usual",
      translation: "дом",
    });
    expect(await tap(ids, ids.copy)).toEqual({
      state: "closed",
      shown: "pongo",
      text: TRANSLATE_CLOSED,
    });
    expect(model.requests).toHaveLength(0);
  });

  it("closes the lesson and its rules, and refuses «Здесь ошибка» for them", async () => {
    const ids = await removed();
    const entryId = (await copyOf(ids.profileId, ids.rule)).id;

    expect(await checkRule(env, ids.userId, ids.profileId, { entryId, note: "" })).toBe("closed");
    expect((await shownRules(ids.userId, ids.profileId)).map((e) => e.closed)).toEqual([
      true,
      true,
    ]);
    expect(await getMaterial(env, ids.userId, ids.copy)).toMatchObject({ closed: true });
    // No correction reaches a notebook that left the class.
    await db().update(textbookEntry).set({ title: "Новое" }).where(eq(textbookEntry.id, ids.rule));
    await updateLessonCopies(env, ids.lesson, noHelp);
    expect((await copyOf(ids.profileId, ids.rule)).title).toBe("Бросить");
    expect(model.requests).toHaveLength(0);
  });

  it("asks no model for its words and rules in the jobs over all notebooks", async () => {
    const ids = await removed();
    const own = await addLesson(ids.profileId);
    const inCopy = { profileId: ids.profileId, materialId: ids.copy };
    await addLine(inCopy, { word: "cerrada", translation: "закрытая" });
    await addLine({ ...inCopy, materialId: own }, { word: "propia", translation: "своя" });
    const rules = [await addRule(ids.profileId, [ids.copy]), await addRule(ids.profileId, [own])];
    for (const [i, title] of ["Regla cerrada", "Regla propia"].entries())
      await db()
        .update(textbookEntry)
        .set({ title, tenses: null })
        .where(eq(textbookEntry.id, rules[i]!));

    await writePartsOfSpeech(env, step);
    await writeRuleTenses(env, step);

    const asked = model.requests.join("\n");
    expect(asked).toContain("propia");
    expect(asked).toContain("Regla propia");
    expect(asked).not.toContain("cerrada");
  });

  it("keeps all help for a rule and a word that an own lesson holds too", async () => {
    const ids = await removed();
    const entryId = (await copyOf(ids.profileId, ids.rule)).id;
    const own = await addLesson(ids.profileId);
    await db().insert(textbookEntrySource).values({ entryId, materialId: own });
    model.answer = { shown: "pongo", base: "ponerse", translation: "начать" };

    expect(
      (await shownRules(ids.userId, ids.profileId)).find((e) => e.id === entryId),
    ).not.toHaveProperty("closed");
    expect(await tap(ids, own)).toMatchObject({ state: "translated", translation: "начать" });
    expect(model.requests).toHaveLength(1);
    model.down = true;
    const checkEnv = { ...env, OPENAI_API_KEY: "test", LESSON_BASE_URL: env.TUTOR_BASE_URL };
    expect(
      await checkRule(checkEnv, ids.userId, ids.profileId, { entryId, note: "" }),
    ).toMatchObject({ status: "failed" });
  });
});

describe("a read-only notebook", () => {
  it("refuses each change to its textbook and dictionary", async () => {
    const ids = await copiedLesson();
    const { userId, profileId, copy } = ids;
    await createProfile(env, userId, "es");
    await releaseClassProfile(env, userId, ids.classroomId);
    const entryId = (await copyOf(profileId, ids.rule)).id;
    const wordId = (await wordOf(profileId, ids.casa))!.id;

    const tapped = { materialId: copy, phrase: PHRASE, position: 1 };
    expect(await addDictionaryWord(env, userId, profileId, tapped)).toBe("readOnly");
    expect(await checkRule(env, userId, profileId, { entryId, note: "" })).toBe("readOnly");
    expect(await moveDictionaryWord(env, userId, profileId, wordId, { topic: "time" })).toBe(
      "readOnly",
    );
    expect(await setDictionaryWordKnown(env, userId, profileId, wordId, { known: true })).toBe(
      "readOnly",
    );
    const upload = { sources: [{ fileName: "a.txt", mimeType: "text/plain", size: 1 }] };
    expect(await createMaterial(env, {} as never, userId, profileId, upload)).toEqual({
      ok: false,
      error: "readOnly",
    });
    expect(await deleteMaterial(env, userId, copy)).toBe("readOnly");
    expect(
      await db()
        .select()
        .from(material)
        .where(and(eq(material.profileId, profileId), inArray(material.id, [copy]))),
    ).toHaveLength(1);
  });
});

describe("the notebook of an own lesson", () => {
  it("closes nothing", async () => {
    const { userId, profileId, materialId } = await seedLesson();
    expect(await getMaterial(env, userId, materialId)).not.toHaveProperty("closed");
    await addRule(profileId, [materialId]);
    expect((await shownRules(userId, profileId))[0]).not.toHaveProperty("closed");
  });
});
