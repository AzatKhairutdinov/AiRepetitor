// «В словарь» with a real D1: the test runs inside workerd (apps/api/vitest.config.ts). The model
// is faked.
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { dictionaryTopic, dictionaryWordSource, wordTranslation } from "../../db/schema.ts";
import { deleteMaterial } from "../lifecycle/index.ts";
import { addDictionaryWord } from "./addWord.ts";
import { dictionaryStatements, redoWordStatements } from "./dictionary.ts";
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
import { translateWord } from "./wordTranslate.ts";

fakeModel();

const DEJAR_DE = {
  shown: "Dejó de",
  base: "dejar de",
  translation: "перестать",
  pair: true,
  topic: "Время и частота",
};

beforeEach(() => {
  model.answer = DEJAR_DE;
});

type Ids = Awaited<ReturnType<typeof seedLesson>>;

const request = (source: { materialId: string } | { entryId: string }) => ({
  ...source,
  phrase: "Dejó de fumar",
  position: 0,
});

const shown = ({ userId, profileId, materialId }: Ids) =>
  translateWord(env, userId, profileId, request({ materialId }));

const press = ({ userId, profileId, materialId }: Ids) =>
  addDictionaryWord(env, userId, profileId, request({ materialId }));

/** The key of the Topic of a word of «Словарь». */
async function topicOf(profileId: string, word: string) {
  const line = (await linesOf(profileId)).find((l) => l.word === word)!;
  const [topic] = await db()
    .select()
    .from(dictionaryTopic)
    .where(eq(dictionaryTopic.id, line.topicId));
  return topic!.title;
}

const lessonsOf = async (wordId: string) =>
  (await db().select().from(dictionaryWordSource).where(eq(dictionaryWordSource.wordId, wordId)))
    .map((s) => s.materialId)
    .sort();

describe("«В словарь»", () => {
  it("adds a pair as a line of its own, once, only when the Learner presses", async () => {
    const ids = await seedLesson();
    const dejar = await addLine(ids, {
      word: "dejar",
      translation: "оставлять",
      partOfSpeech: "verb",
    });
    await shown(ids);
    expect(await linesOf(ids.profileId)).toHaveLength(1);

    const added = await press(ids);
    expect(added).toEqual({ wordId: expect.any(String) });
    expect(added).not.toEqual({ wordId: dejar });
    expect(await press(ids)).toEqual(added);
    expect(await shown(ids)).toMatchObject({ inDictionary: true });

    const lines = await linesOf(ids.profileId);
    expect(lines.map((l) => [l.word, l.translation, l.addedByLearner]).sort()).toEqual(
      [
        ["dejar de", "перестать", true],
        ["dejar", "оставлять", false],
      ].sort(),
    );
    expect(lines.find((l) => l.word === "dejar de")!.partOfSpeech).toBe("phrase");
    expect(await topicOf(ids.profileId, "dejar de")).toBe("Время и частота");
  });

  it("puts a word with no sure topic in «Разобрать»", async () => {
    const ids = await seedLesson();
    model.answer = { ...DEJAR_DE, topic: null };
    await shown(ids);
    await press(ids);
    expect(await topicOf(ids.profileId, "dejar de")).toBe("Разобрать");
  });

  it("adds only what the window showed, to a Profile of the user", async () => {
    const ids = await seedLesson();
    const other = await seedLesson();
    expect(await press(ids)).toBe("notFound");
    await shown(ids);
    expect(await addDictionaryWord(env, other.userId, ids.profileId, request(ids))).toBe(
      "notFound",
    );
    expect(await linesOf(ids.profileId)).toEqual([]);
  });

  it("keeps the word when its lesson is made again", async () => {
    const ids = await seedLesson();
    await shown(ids);
    await press(ids);
    const d = db();
    const [topics, words] = await d.batch(dictionaryStatements(d, ids.profileId));

    const { statements } = await redoWordStatements(
      d,
      { topics, words },
      { materialId: ids.materialId, words: [], used: [], forgetHelp: () => [] },
    );
    const [first, ...rest] = statements;
    await d.batch([first!, ...rest]);

    expect(await linesOf(ids.profileId)).toMatchObject([{ word: "dejar de" }]);
  });

  it("links a word of «Учебник» to each lesson of its rule, and goes with the last one", async () => {
    const ids = await seedLesson();
    const second = await addLesson(ids.profileId);
    const entryId = await addRule(ids.profileId, [ids.materialId, second]);
    await translateWord(env, ids.userId, ids.profileId, request({ entryId }));

    const added = await addDictionaryWord(env, ids.userId, ids.profileId, request({ entryId }));
    const { wordId } = added as Exclude<typeof added, string>;
    expect(await lessonsOf(wordId)).toEqual([ids.materialId, second].sort());

    expect(await deleteMaterial(env, ids.userId, ids.materialId)).toBe("ok");
    expect(await linesOf(ids.profileId)).toHaveLength(1);
    expect(await deleteMaterial(env, ids.userId, second)).toBe("ok");
    expect(await linesOf(ids.profileId)).toEqual([]);
    // The stored answers go with their lesson.
    expect(
      await db().select().from(wordTranslation).where(eq(wordTranslation.profileId, ids.profileId)),
    ).toEqual([]);
  });
});
