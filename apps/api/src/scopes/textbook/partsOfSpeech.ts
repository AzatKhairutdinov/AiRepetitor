// The part of speech of the words of «Словарь» that have none: the words saved before the app kept
// it, and those that a lesson did not name. A job asks the Tutor (orchestration/workflow.ts), and a
// Spanish verb then gets its table (verbTables.ts). Another part of speech is «other», so no one
// asks about the word again. One batch of words of one Profile is one question to the Tutor; a
// Material that gave a word pays for it.
import type { WorkflowStep } from "cloudflare:workers";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { z } from "zod";
import type { LanguageCode } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { dictionaryWord, dictionaryWordSource, profile } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { structured } from "../../shared/structured.ts";
import { askStructured, fill } from "../digest/index.ts";
import { tutorModel } from "../../shared/models/roles.ts";
import { embeddedPlaybook } from "../playbook/index.ts";
import { languageName } from "../profiles/index.ts";
import { openLessonIds } from "./closedLessons.ts";
import { batchesByProfile } from "./dictionary.ts";
import { PARTS_OF_SPEECH } from "./wordFields.ts";

/** Words of one Profile that one durable step asks about. */
const BATCH = 50;
/** Tries of one word after each start of the app: every try can cost money. */
const TRIES = 3;
const tries = new Map<string, number>();

/** The words with no part of speech, of all Profiles or of `ids`. */
const unnamedWords = (env: Env, ids?: readonly string[]) =>
  drizzle(env.DB)
    .select({
      id: dictionaryWord.id,
      profileId: dictionaryWord.profileId,
      language: profile.language,
      word: dictionaryWord.word,
      translation: dictionaryWord.translation,
      example: dictionaryWord.example,
      // One of the Materials that gave the word.
      materialId: sql<string>`min(${dictionaryWordSource.materialId})`,
    })
    .from(dictionaryWord)
    .innerJoin(profile, eq(profile.id, dictionaryWord.profileId))
    .innerJoin(dictionaryWordSource, eq(dictionaryWordSource.wordId, dictionaryWord.id))
    .where(
      and(
        isNull(dictionaryWord.partOfSpeech),
        inArray(dictionaryWordSource.materialId, openLessonIds(drizzle(env.DB))),
        ids && inArray(dictionaryWord.id, [...ids]),
      ),
    )
    .groupBy(dictionaryWord.id)
    .orderBy(asc(dictionaryWord.profileId), asc(dictionaryWord.wordKey));

/** The words still to try. */
const wordsToTry = async (env: Env) =>
  (await unnamedWords(env)).filter((w) => (tries.get(w.id) ?? 0) < TRIES);

export const hasWordsWithoutPartOfSpeech = async (env: Env) => (await wordsToTry(env)).length > 0;

/** The Tutor's answer: the part of speech for the number of each word, none for another one. */
const answered = structured(
  "PartsOfSpeech",
  z.object({
    words: z.array(
      z.object({
        number: z.number().int(),
        partOfSpeech: z.enum(PARTS_OF_SPEECH).optional().catch(undefined),
      }),
    ),
  }),
);

/**
 * Asks the Tutor about these words of one Profile and saves the answers in one D1 batch. A word with
 * no answer stays with none. Throws when the Tutor gives no answer.
 */
async function writeBatch(env: Env, ids: readonly string[]): Promise<void> {
  const words = await unnamedWords(env, ids);
  if (words.length === 0) return;
  const { language, materialId } = words[0]!;
  // The embedded Playbook: the Editions of old Materials have no such instruction.
  const instruction = embeddedPlaybook().file("content/tutor/parts-of-speech.md");
  const answer = await askStructured(
    env,
    tutorModel(env),
    materialId,
    "partsOfSpeech",
    answered,
    "частей речи",
    fill(instruction, languageName(language as LanguageCode)),
    words
      .map((w, i) =>
        [
          `${i + 1}. ${w.word} — ${w.translation}`,
          ...(w.example ? [`Пример: ${w.example}`] : []),
        ].join("\n"),
      )
      .join("\n\n"),
  );
  const d = drizzle(env.DB);
  const [first, ...rest] = words.flatMap((w, i) => {
    const found = answer.words.find((a) => a.number === i + 1);
    if (!found) return [];
    return [
      d
        .update(dictionaryWord)
        .set({ partOfSpeech: found.partOfSpeech ?? "other" })
        .where(and(eq(dictionaryWord.id, w.id), isNull(dictionaryWord.partOfSpeech))),
    ];
  });
  if (first) await d.batch([first, ...rest]);
}

/**
 * Writes the part of speech of every word with none, one durable step for each batch. A step is never
 * retried: a later run takes a failed word again, a few times after each start of the app. It does
 * not throw on a failure, so one batch does not stop the others.
 */
export async function writePartsOfSpeech(env: Env, step: Pick<WorkflowStep, "do">): Promise<void> {
  const batches = await step.do("words with no part of speech", async () =>
    batchesByProfile(await wordsToTry(env), BATCH),
  );
  for (const ids of batches)
    await step.do(`parts of speech of ${ids[0]}`, { retries: { limit: 0, delay: 0 } }, async () => {
      for (const id of ids) tries.set(id, (tries.get(id) ?? 0) + 1);
      try {
        await writeBatch(env, ids);
      } catch (error) {
        console.error("Could not write the parts of speech", ids, error);
      }
    });
}
