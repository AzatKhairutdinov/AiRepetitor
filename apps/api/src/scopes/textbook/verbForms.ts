// The «я» form of the verbs of «Словарь», for the form a Learner has to learn by heart: «conducir –
// yo conduzco». A job writes it (orchestration/workflow.ts) for every word not checked yet, those of
// new lessons too: the Tutor says which words are verbs and gives the form. Only the form of a word
// changes. A word with no form to show gets an empty text, so no one asks about it again. One batch
// of words of one Profile is one question to the Tutor; a Material that gave a word pays for it.
import type { WorkflowStep } from "cloudflare:workers";
import { and, asc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { z } from "zod";
import type { LanguageCode } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { dictionaryWord, dictionaryWordSource, profile } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { structured } from "../../shared/structured.ts";
import { askStructured, fill } from "../digest/index.ts";
import { embeddedPlaybook } from "../playbook/index.ts";
import { languageName } from "../profiles/index.ts";
import { batchesByProfile } from "./dictionary.ts";

/** Words of one Profile that one durable step asks about. */
const BATCH = 50;
/** Tries of one word after each start of the app: every try can cost money. */
const TRIES = 3;
const tries = new Map<string, number>();
/** A form is a word or two: a longer answer explains something. */
const FORM_LENGTH = 60;

/** The words not checked yet, of all Profiles or of `ids`. Chinese verbs have no forms. */
const uncheckedWords = (env: Env, ids?: readonly string[]) =>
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
        isNull(dictionaryWord.form),
        ne(profile.language, "zh"),
        ids && inArray(dictionaryWord.id, [...ids]),
      ),
    )
    .groupBy(dictionaryWord.id)
    .orderBy(asc(dictionaryWord.profileId), asc(dictionaryWord.wordKey));

/** The words still to try. */
const wordsToTry = async (env: Env) =>
  (await uncheckedWords(env)).filter((w) => (tries.get(w.id) ?? 0) < TRIES);

export const hasWordsWithoutForm = async (env: Env) => (await wordsToTry(env)).length > 0;

/** The Tutor's answer: the form for the number of each word, none when there is none to show. */
const answered = structured(
  "VerbForms",
  z.object({
    words: z.array(z.object({ number: z.number().int(), form: z.string().optional() })),
  }),
);

/** A word as the Tutor reads it. */
const wordText = (
  w: { word: string; translation: string; example: string | null },
  number: number,
) =>
  [`${number}. ${w.word} — ${w.translation}`, ...(w.example ? [`Пример: ${w.example}`] : [])].join(
    "\n",
  );

/** No learned language is written in Cyrillic here: Serbian is stored in Latin letters. */
const fits = (form: string) => form.length <= FORM_LENGTH && !/\p{Script=Cyrillic}/u.test(form);

/**
 * Asks the Tutor about these words of one Profile and saves their forms in one D1 batch. A word with
 * no fit answer stays unchecked. Throws when the Tutor gives no answer.
 */
async function writeBatch(env: Env, ids: readonly string[]): Promise<void> {
  const words = await uncheckedWords(env, ids);
  if (words.length === 0) return;
  const { language, materialId } = words[0]!;
  // The embedded Playbook: the Editions of old Materials have no such instruction.
  const instruction = embeddedPlaybook().file("content/tutor/forms.md");
  const answer = await askStructured(
    env,
    materialId,
    "verbForms",
    answered,
    "форм глаголов",
    fill(instruction, languageName(language as LanguageCode)),
    words.map((w, i) => wordText(w, i + 1)).join("\n\n"),
  );
  const d = drizzle(env.DB);
  const [first, ...rest] = words.flatMap((w, i) => {
    const found = answer.words.find((a) => a.number === i + 1);
    const form = found?.form?.trim() ?? "";
    if (!found || !fits(form)) return [];
    return [
      d
        .update(dictionaryWord)
        .set({ form })
        .where(and(eq(dictionaryWord.id, w.id), isNull(dictionaryWord.form))),
    ];
  });
  if (first) await d.batch([first, ...rest]);
}

/**
 * Writes the form of every word not checked, one durable step for each batch. A step is never
 * retried: a later run takes a failed word again, a few times after each start of the app. It does
 * not throw on a failure, so one batch does not stop the others.
 */
export async function writeVerbForms(env: Env, step: Pick<WorkflowStep, "do">): Promise<void> {
  const batches = await step.do("words with no form", async () =>
    batchesByProfile(await wordsToTry(env), BATCH),
  );
  for (const ids of batches)
    await step.do(`forms of ${ids[0]}`, { retries: { limit: 0, delay: 0 } }, async () => {
      for (const id of ids) tries.set(id, (tries.get(id) ?? 0) + 1);
      try {
        await writeBatch(env, ids);
      } catch (error) {
        console.error("Could not write the forms of verbs", ids, error);
      }
    });
}
