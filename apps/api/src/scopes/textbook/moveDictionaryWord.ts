// The Learner's own choice of the Topic of a word (ADR 0031). No lesson changes it later: a known
// word gets another Topic only while it waits in «Разобрать» (`addWordStatements`), and a Learner
// cannot choose «Разобрать».
import { and, eq } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { drizzle } from "drizzle-orm/d1";
import type {
  MoveDictionaryWordRequest,
  MoveDictionaryWordResponse,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { dictionaryTopic, dictionaryWord, profile } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { topicIdsOf } from "./dictionary.ts";
import { FIXED_TOPICS } from "./topics.ts";

/**
 * Moves a word of the Learner's Dictionary to the fixed Topic `topic`, or back to the stored Topic
 * `topicId`. A fixed Topic is made when the Profile does not have it yet. A Topic left with no word
 * stays, so the word can go back. `notFound` when the word or the Profile is not this Learner's;
 * `badTopic` unless the request names exactly one Topic the word can go to.
 */
export async function moveDictionaryWord(
  env: Env,
  userId: string,
  profileId: string,
  wordId: string,
  { topic, topicId }: MoveDictionaryWordRequest,
): Promise<MoveDictionaryWordResponse | "notFound" | "badTopic"> {
  const d = drizzle(env.DB);
  const [word] = await d
    .select({ topicId: dictionaryWord.topicId })
    .from(dictionaryWord)
    .innerJoin(profile, eq(profile.id, dictionaryWord.profileId))
    .where(
      and(eq(dictionaryWord.id, wordId), eq(profile.id, profileId), eq(profile.userId, userId)),
    );
  if (!word) return "notFound";
  if ((topic === undefined) === (topicId === undefined)) return "badTopic";
  const topics = await d
    .select()
    .from(dictionaryTopic)
    .where(eq(dictionaryTopic.profileId, profileId));

  const statements: BatchItem<"sqlite">[] = [];
  const fixed = FIXED_TOPICS.find((t) => t.key === topic);
  const target = fixed
    ? topicIdsOf(d, topics, profileId, statements).idOf(fixed)
    : topics.find((t) => t.id === topicId)?.id;
  if (!target) return "badTopic";
  const move = d
    .update(dictionaryWord)
    .set({ topicId: target })
    .where(eq(dictionaryWord.id, wordId));
  // The insert of a new Topic first: the word points to it.
  const [create] = statements;
  await d.batch(create ? [create, move] : [move]);
  return { previousTopicId: word.topicId };
}
