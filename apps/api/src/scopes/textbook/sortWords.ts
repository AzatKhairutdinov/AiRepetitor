// The one-time sort of the words in old Topics, those with no key (ADR 0031): the Tutor gives each
// word one of the fixed Topics, and only the Topic of the word changes. One Profile is one question
// to the Tutor and one D1 batch that moves its words. The old Topic rows stay: an empty one does not
// show.
import type { WorkflowStep } from "cloudflare:workers";
import { and, asc, eq, isNull, min } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { z } from "zod";
import type { LanguageCode } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { dictionaryTopic, dictionaryWord, dictionaryWordSource, profile } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { ModelUnavailable, chat } from "../../shared/models/chat.ts";
import { tutorModel } from "../../shared/models/roles.ts";
import { structured } from "../../shared/structured.ts";
import { TUTOR_MAX_TOKENS, fill } from "../digest/index.ts";
import {
  type ModelCallRecord,
  costMicroUsd,
  learnerStepCostMicroUsd,
  recordCall,
  tokensWithin,
} from "../economy/index.ts";
import { embeddedPlaybook } from "../playbook/index.ts";
import { languageName } from "../profiles/index.ts";
import { chosenTopic, dictionaryStatements, topicIdsOf } from "./dictionary.ts";
import { modelWordSchema } from "./wordFields.ts";

/** The sort costs at most $0.02 for a Learner, all calls and tries together. */
const SORT_LIMIT_MICRO_USD = 20_000;

/** Tries of one Profile after each start of the app: every try can cost money. */
const SORT_TRIES = 3;
const tries = new Map<string, number>();

/**
 * The words in old Topics, all or of one Profile. Each comes with one of its Materials, which pays
 * for the call; a word with no Material is about to go.
 */
const unsortedWords = (env: Env, profileId?: string) =>
  drizzle(env.DB)
    .select({
      id: dictionaryWord.id,
      profileId: dictionaryWord.profileId,
      language: profile.language,
      topicId: dictionaryWord.topicId,
      word: dictionaryWord.word,
      article: dictionaryWord.article,
      translation: dictionaryWord.translation,
      example: dictionaryWord.example,
      materialId: min(dictionaryWordSource.materialId),
    })
    .from(dictionaryWord)
    .innerJoin(dictionaryTopic, eq(dictionaryTopic.id, dictionaryWord.topicId))
    .innerJoin(dictionaryWordSource, eq(dictionaryWordSource.wordId, dictionaryWord.id))
    .innerJoin(profile, eq(profile.id, dictionaryWord.profileId))
    .where(
      and(
        isNull(dictionaryTopic.key),
        profileId ? eq(dictionaryWord.profileId, profileId) : undefined,
      ),
    )
    .groupBy(dictionaryWord.id)
    .orderBy(asc(dictionaryWord.profileId), asc(dictionaryWord.wordKey));

/** The Profiles still to try. */
async function profilesToSort(env: Env): Promise<string[]> {
  const ids = new Set((await unsortedWords(env)).map((w) => w.profileId));
  return [...ids].filter((id) => (tries.get(id) ?? 0) < SORT_TRIES);
}

export const hasUnsortedWords = async (env: Env) => (await profilesToSort(env)).length > 0;

/** The Tutor's answer: a Topic for the number of each word. */
const sorted = structured(
  "sortWords",
  z.object({
    words: z.array(z.object({ number: z.number().int(), topic: modelWordSchema.shape.topic })),
  }),
);

/** A word as the Tutor reads it. */
const wordText = (
  w: { article: string | null; word: string; translation: string; example: string | null },
  number: number,
) =>
  [
    `${number}. ${[w.article, w.word].filter(Boolean).join(" ")} — ${w.translation}`,
    ...(w.example ? [`Пример: ${w.example}`] : []),
  ].join("\n");

/** Records a call for the costs of the Team. The Material may be deleted while the Tutor works. */
async function pay(env: Env, materialId: string, call: ModelCallRecord) {
  try {
    await recordCall(env, materialId, call);
  } catch (error) {
    console.error("Could not record a call about the Topics of words", materialId, call, error);
  }
}

/**
 * Asks the Tutor once, if the limit of the Learner pays for the most the call can cost, and records
 * what it cost. `chat` tries again only after a refusal, which costs nothing.
 */
async function askOnce(
  env: Env,
  words: Awaited<ReturnType<typeof unsortedWords>>,
): Promise<string> {
  const { profileId, language, materialId } = words[0]!;
  const model = tutorModel(env);
  // The embedded Playbook: the Editions of old Materials have no such instruction.
  const instruction = embeddedPlaybook().file("content/tutor/dictionary-sort.md");
  const messages = [
    { role: "system" as const, content: fill(instruction, languageName(language as LanguageCode)) },
    { role: "user" as const, content: words.map((w, i) => wordText(w, i + 1)).join("\n\n") },
  ];
  const json = sorted.responseFormat();
  // A token is at least one character, so this is never less than what is billed.
  const inputBound = JSON.stringify([messages, json]).length;
  const left = SORT_LIMIT_MICRO_USD - (await learnerStepCostMicroUsd(env, profileId, "sortWords"));
  // Room for the model's reasoning too, but not so much that one lost answer takes the whole limit.
  const maxTokens = tokensWithin(
    model.model,
    inputBound,
    left,
    Math.min(TUTOR_MAX_TOKENS, 4_000 + 150 * words.length),
  );
  // With less room than this, the answer about every word does not fit.
  if (maxTokens < 500 + 30 * words.length)
    throw new Error(`The sort of the words of ${profileId} reached its AI cost limit`);

  const highest = costMicroUsd(model.model, inputBound, maxTokens);
  const record = { step: "sortWords", model: model.model } as const;
  let result;
  try {
    result = await chat(model, messages, { json, maxTokens, retryRefusalsOnly: true });
  } catch (error) {
    // A call with no answer may be billed.
    if (!(error instanceof ModelUnavailable && error.refused))
      await pay(env, materialId!, { ...record, costMicroUsd: highest });
    throw error;
  }
  const { inputTokens, outputTokens, reasoningTokens } = result;
  await pay(env, materialId!, {
    ...record,
    inputTokens,
    outputTokens,
    reasoningTokens,
    costMicroUsd:
      inputTokens || outputTokens ? costMicroUsd(model.model, inputTokens, outputTokens) : highest,
  });
  return result.text;
}

/**
 * Sorts the words of one Profile: one question to the Tutor, then one D1 batch. On an unfit answer
 * it throws and writes nothing.
 */
async function sortProfile(env: Env, profileId: string): Promise<void> {
  const words = await unsortedWords(env, profileId);
  if (words.length === 0) return;
  const read = sorted.read(await askOnce(env, words));
  if (!read.ok) throw new Error(`Answer outside the schema: ${read.errors.join("; ")}`);
  const answered = new Map(read.value.words.map((w) => [w.number, w.topic]));
  if (read.value.words.length !== words.length || !words.every((_, i) => answered.has(i + 1)))
    throw new Error("The answer does not name each word once");

  const d = drizzle(env.DB);
  // Read again: a new lesson may have made a Topic while the Tutor answered.
  const [topics] = await d.batch(dictionaryStatements(d, profileId));
  const made: Parameters<typeof topicIdsOf>[3] = [];
  const { idOf } = topicIdsOf(d, topics, profileId, made);
  const moves = words.map((w, i) =>
    d
      .update(dictionaryWord)
      .set({ topicId: idOf(chosenTopic(answered.get(i + 1))) })
      // Only while the word is still in its old Topic.
      .where(and(eq(dictionaryWord.id, w.id), eq(dictionaryWord.topicId, w.topicId))),
  );
  const [first, ...rest] = [...made, ...moves];
  await d.batch([first!, ...rest]);
}

/**
 * Sorts the words of every Profile, one durable step for each. A step is never retried: a later run
 * takes a failed Profile again, a few times after each start of the app.
 */
export async function sortOldWords(env: Env, step: Pick<WorkflowStep, "do">): Promise<void> {
  const ids = await step.do("words in old topics", () => profilesToSort(env));
  for (const id of ids)
    await step.do(`topics of words ${id}`, { retries: { limit: 0, delay: 0 } }, async () => {
      tries.set(id, (tries.get(id) ?? 0) + 1);
      try {
        await sortProfile(env, id);
      } catch (error) {
        console.error("Could not sort the words of a Profile into Topics", id, error);
      }
    });
}
