// A Learner with a lesson and lines of «Словарь» in a real D1, and a faked model, for the tests of
// a tapped word (wordTranslate.test.ts, addWord.test.ts).
import { env as workerEnv } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { afterAll, beforeAll, beforeEach } from "vitest";
import type { Digest } from "../../../../../libs/contract/src/server/api.schemas.ts";
import {
  dictionaryTopic,
  dictionaryWord,
  dictionaryWordSource,
  material,
  materialDigest,
  profile,
  textbookEntry,
  textbookEntrySource,
  textbookTopic,
  user,
} from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";

export const db = () => drizzle((workerEnv as unknown as Pick<Env, "DB">).DB);
export const env = {
  ...(workerEnv as object),
  DEEPINFRA_API_KEY: "test",
  TUTOR_BASE_URL: "https://models.test/v1",
} as Env;

/** What the faked model was asked, and how it answers. */
export const model = { requests: [] as string[], down: false, answer: {} as object };

/** Puts the faked model in place of the network for the tests of a file. */
export function fakeModel() {
  const realFetch = globalThis.fetch;
  beforeAll(() => {
    globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(init!.body as string) as { messages: { content: string }[] };
      model.requests.push(body.messages[1]!.content);
      // A status that is not tried again.
      if (model.down) return new Response("no", { status: 400 });
      return Response.json({
        choices: [{ message: { content: JSON.stringify(model.answer) } }],
        usage: { prompt_tokens: 1000, completion_tokens: 100 },
      });
    }) as typeof fetch;
  });
  afterAll(() => {
    globalThis.fetch = realFetch;
  });
  beforeEach(() => {
    model.requests = [];
    model.down = false;
  });
}

let seeded = 0;
const nextId = () => `tap-${crypto.randomUUID().slice(0, 8)}-${++seeded}`;

/** One more lesson of the Profile, with these words in its «Слова». */
export async function addLesson(profileId: string, words: Digest["words"] = []) {
  const materialId = nextId();
  await db().insert(material).values({ id: materialId, profileId, status: "digestReady" });
  const digest: Digest = { about: "Урок.", map: [], blocks: [], words };
  await db()
    .insert(materialDigest)
    .values({ materialId, digest: JSON.stringify(digest), playbookEdition: "1" });
  return materialId;
}

/** A Learner of Spanish with one lesson. */
export async function seedLesson(words: Digest["words"] = []) {
  const userId = nextId();
  const profileId = nextId();
  await db()
    .insert(user)
    .values({ id: userId, name: "Ученик", email: `${userId}@example.com` });
  await db().insert(profile).values({ id: profileId, userId, language: "es" });
  return { userId, profileId, materialId: await addLesson(profileId, words) };
}

/** A rule of «Учебник» from these lessons; gives its id. */
export async function addRule(profileId: string, materialIds: readonly string[]) {
  const topicId = nextId();
  const entryId = nextId();
  await db()
    .insert(textbookTopic)
    .values({ id: topicId, profileId, section: "grammar", title: "Глаголы", position: 0 });
  await db().insert(textbookEntry).values({
    id: entryId,
    topicId,
    title: "Бросить",
    rule: "[]",
    examples: "[]",
    tenses: "[]",
    position: 0,
  });
  await db()
    .insert(textbookEntrySource)
    .values(materialIds.map((materialId) => ({ entryId, materialId })));
  return entryId;
}

/** A line of «Словарь» that a lesson gave. */
export async function addLine(
  { profileId, materialId }: { profileId: string; materialId: string },
  line: { word: string; translation: string; article?: string; partOfSpeech?: string },
) {
  const topicId = nextId();
  const id = nextId();
  await db()
    .insert(dictionaryTopic)
    .values({ id: topicId, profileId, title: `Тема ${topicId}`, position: 0 });
  await db()
    .insert(dictionaryWord)
    .values({ id, profileId, topicId, wordKey: line.word, ...line });
  await db().insert(dictionaryWordSource).values({ wordId: id, materialId });
  return id;
}

export const linesOf = (profileId: string) =>
  db().select().from(dictionaryWord).where(eq(dictionaryWord.profileId, profileId));
