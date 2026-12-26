// One example sentence for a tense card of the window «Спряжение» (ADR 0050, 0051, 0052): in Spanish,
// French and German for each passed tense, in English for each card. A job
// (orchestration/workflow.ts) writes the missing ones: the Tutor writes the sentence and its
// translation, code finds the form of the table in it, and the Methodologist checks both. Only a
// checked one is saved, on the record of the table, so all Learners share it. No model writes a form
// of the table. One batch of cards of one Profile is one question to each model; a Material that
// gave a word pays for it.
import { NO_FORM } from "@airepetitor/formats/verbs";
import type { WorkflowStep } from "cloudflare:workers";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { z } from "zod";
import type { CodeChecks } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { verbForm } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { methodologistModel, tutorModel } from "../../shared/models/roles.ts";
import { plainRussianViolations, structured } from "../../shared/structured.ts";
import { METHODOLOGIST_MAX_TOKENS, ask, askStructured, fill } from "../digest/index.ts";
import { type Playbook, currentEdition, loadPlaybook, standardsFor } from "../playbook/index.ts";
import { languageName } from "../profiles/index.ts";
import { batchesByProfile, titleKey } from "./dictionary.ts";
import { type Example, type Examples, readyTables } from "./readyTables.ts";
import { passedTensesByProfile } from "./ruleTenses.ts";
import {
  type Forms,
  VERB_LANGUAGES,
  VERB_LANGUAGE_CODES,
  type VerbLanguageCode,
} from "./verbLanguages.ts";
import { verbUses } from "./verbTables.ts";

/** Cards of one Profile that one durable step writes. */
const BATCH = 20;
/** Failed tries of one card after each start of the app: every try can cost money. */
const TRIES = 3;
const tries = new Map<string, number>();

/** Longer sentences and translations do not fit a card. */
const SENTENCE_LENGTH = 120;
const TRANSLATION_LENGTH = 300;

/** The forms of a row that exist. */
const formsOf = (table: Forms, row: string) =>
  table[row]!.filter((form): form is string => form !== null && form !== NO_FORM);

/** Where the sentence has a form of the tense. */
function foundForm(language: VerbLanguageCode, table: Forms, row: string, sentence: string) {
  // The longest first: «me voy» before «voy».
  return formsOf(table, row)
    .toSorted((a, b) => b.length - a.length)
    .map((form) => VERB_LANGUAGES[language].find(sentence, form, row))
    .find((match) => match !== null);
}

/**
 * The example of a tense cut around its form, which the window marks: in English without the
 * auxiliary. None when the sentence has no form of the tense: a table built again can have other
 * forms.
 */
export function shownExample(
  language: VerbLanguageCode,
  table: Forms,
  row: string,
  example: Example | undefined,
) {
  if (!example) return undefined;
  const sentence = example.sentence.normalize("NFC");
  const found = foundForm(language, table, row, sentence);
  if (!found) return undefined;
  const from = found.index + VERB_LANGUAGES[language].markFrom(row, found[0]);
  const to = found.index + found[0].length;
  return {
    before: sentence.slice(0, from),
    form: sentence.slice(from, to),
    after: sentence.slice(to),
    translation: example.translation,
  };
}

/** A tense card with no checked example. */
interface Card {
  /** The record and the tense: two Learners of one table make one card. */
  id: string;
  recordId: string;
  language: VerbLanguageCode;
  row: string;
  table: Forms;
  /** The Profile and the word that the card is written for. */
  profileId: string;
  word: string;
  translation: string;
  materialId: string;
}

/**
 * The cards of one language that lack an example, those of one Profile together. A table by person
 * needs one on each passed tense only, a row of forms one on each card.
 */
async function lackingCardsOf(
  env: Env,
  language: VerbLanguageCode,
  passed: ReadonlyMap<string, ReadonlySet<string>>,
): Promise<Card[]> {
  const { cards: rows, exampleOnEachCard } = VERB_LANGUAGES[language];
  if (!exampleOnEachCard && passed.size === 0) return [];
  const uses = (await verbUses(env, language))
    .filter((use) => exampleOnEachCard || passed.has(use.profileId))
    .toSorted((a, b) => a.profileId.localeCompare(b.profileId));
  const tables = await readyTables(env, language, [...new Set(uses.map((use) => use.verb))]);
  const cards = new Map<string, Card>();
  for (const { verb, word, translation, profileId, materialId } of uses) {
    const ready = tables(verb, titleKey(translation));
    if (!ready) continue;
    const { id: recordId, table, examples } = ready;
    for (const row of exampleOnEachCard ? Object.keys(rows) : passed.get(profileId)!) {
      const id = `${recordId}:${row}`;
      if (cards.has(id) || formsOf(table, row).length === 0) continue;
      if (shownExample(language, table, row, examples[row])) continue;
      const card = { id, recordId, language, row, table, profileId, word, translation, materialId };
      cards.set(id, card);
    }
  }
  return [...cards.values()];
}

/** The cards that lack an example. A Profile has one language, so its cards stay together. */
async function lackingCards(env: Env): Promise<Card[]> {
  const passed = await passedTensesByProfile(env);
  const cards: Card[] = [];
  for (const language of VERB_LANGUAGE_CODES)
    cards.push(...(await lackingCardsOf(env, language, passed)));
  return cards;
}

/** The cards still to try. */
const cardsToTry = async (env: Env) =>
  (await lackingCards(env)).filter((card) => (tries.get(card.id) ?? 0) < TRIES);

export const hasCardsWithoutExample = async (env: Env) => (await cardsToTry(env)).length > 0;

/** The Tutor's answer: a sentence and its translation for the number of each card. */
const written = structured(
  "VerbExamples",
  z.object({
    examples: z.array(
      z.object({ number: z.number().int(), sentence: z.string(), translation: z.string() }),
    ),
  }),
);

/** The Methodologist's answer about the examples by their numbers. */
const reviewed = structured(
  "ExampleChecks",
  z.object({
    checks: z.array(
      z.object({ number: z.number().int(), ok: z.boolean(), problem: z.string().optional() }),
    ),
  }),
);

/** A card as the Tutor reads it. */
const cardText = ({ word, translation, language, table, row }: Card, number: number) =>
  [
    `## Карточка ${number}`,
    `Глагол: ${word} — ${translation}`,
    `Время: ${VERB_LANGUAGES[language].cards[row]}`,
    `Формы: ${VERB_LANGUAGES[language].formsText(table, row)}`,
  ].join("\n");

/** A written example as the Methodologist reads it, with the form that code found. */
const exampleText = (
  { card, example, form }: { card: Card; example: Example; form: string },
  number: number,
) =>
  [
    `## Пример ${number}`,
    `Глагол: ${card.word} — ${card.translation}`,
    `Время: ${VERB_LANGUAGES[card.language].cards[card.row]}`,
    `Предложение: ${example.sentence}`,
    `Форма: ${form}`,
    `Перевод: ${example.translation}`,
  ].join("\n");

const instructions = (p: Playbook, agent: "tutor" | "methodologist", code: VerbLanguageCode) => {
  const language = languageName(code);
  return [
    fill(p.file(`content/${agent}/verb-examples.md`), language),
    standardsFor(p, { agent, prompt: "verb-examples.md", learnedLanguage: language }),
    `# Запретные слова\n\n${p.checks.forbiddenWords.join(", ")}`,
  ].join("\n\n");
};

/** The whole form that a written example has, when the example passes the code checks. */
function checkedForm({ language, table, row }: Card, example: Example, checks: CodeChecks) {
  const { sentence, translation } = example;
  const fits =
    sentence.length <= SENTENCE_LENGTH &&
    /\p{Script=Cyrillic}/u.test(translation) &&
    translation.length <= TRANSLATION_LENGTH &&
    plainRussianViolations([{ text: translation, target: false }], checks).length === 0;
  if (!fits) return undefined;
  const found = foundForm(language, table, row, sentence.normalize("NFC"));
  // The Methodologist refuses a part of a form, so a split form goes to it whole.
  return found?.whole ?? found?.[0];
}

/**
 * Writes the examples of these cards of one Profile and saves the good ones in one D1 batch. A card
 * whose example fails a check stays with none. Throws when a model gives no answer.
 */
async function writeBatch(env: Env, ids: readonly string[]): Promise<void> {
  const wanted = new Set(ids);
  const cards = (await lackingCards(env)).filter((card) => wanted.has(card.id));
  if (cards.length === 0) return;
  const p = await loadPlaybook(env, await currentEdition(env));
  const { materialId, language } = cards[0]!;
  const answer = await askStructured(
    env,
    tutorModel(env),
    materialId,
    "writeVerbExamples",
    written,
    "примеров спряжения",
    instructions(p, "tutor", language),
    cards.map((card, i) => cardText(card, i + 1)).join("\n\n"),
  );
  const candidates = cards.flatMap((card, i) => {
    const found = answer.examples.find((e) => e.number === i + 1);
    if (!found) return [];
    const example = { sentence: found.sentence.trim(), translation: found.translation.trim() };
    const form = checkedForm(card, example, p.checks);
    return form ? [{ card, example, form }] : [];
  });
  if (candidates.length === 0) return;
  const review = await ask(
    env,
    methodologistModel(env),
    materialId,
    "reviewVerbExamples",
    [
      { role: "system", content: instructions(p, "methodologist", language) },
      { role: "user", content: candidates.map((c, i) => exampleText(c, i + 1)).join("\n\n") },
    ],
    { json: true, maxTokens: METHODOLOGIST_MAX_TOKENS },
  );
  const read = reviewed.read(review);
  if (!read.ok) throw new Error(`Answer outside the review schema: ${read.errors.join("; ")}`);
  // An example passes with a check that is fine and none that is not.
  const refused = new Set(read.value.checks.filter((c) => !c.ok).map((c) => c.number));
  const accepted = new Set(read.value.checks.filter((c) => c.ok).map((c) => c.number));
  const records = new Map<string, Examples>();
  candidates.forEach(({ card, example }, i) => {
    if (!accepted.has(i + 1) || refused.has(i + 1)) return;
    // A table built again is counted afresh.
    tries.delete(card.id);
    records.set(card.recordId, { ...records.get(card.recordId), [card.row]: example });
  });
  const d = drizzle(env.DB);
  const [first, ...rest] = [...records].map(([recordId, examples]) =>
    d
      .update(verbForm)
      // The other tenses of the record keep their examples.
      .set({
        examples: sql`json_patch(coalesce(${verbForm.examples}, '{}'), ${JSON.stringify(examples)})`,
      })
      .where(eq(verbForm.id, recordId)),
  );
  if (first) await d.batch([first, ...rest]);
}

/**
 * Writes the example of every card with none, one durable step for each batch. A step is never
 * retried: a later run takes a failed card again, a few times after each start of the app. It does
 * not throw on a failure, so one batch does not stop the others.
 */
export async function writeVerbExamples(env: Env, step: Pick<WorkflowStep, "do">): Promise<void> {
  const batches = await step.do("cards with no example", async () =>
    batchesByProfile(await cardsToTry(env), BATCH),
  );
  for (const ids of batches)
    await step.do(`examples ${ids[0]}`, { retries: { limit: 0, delay: 0 } }, async () => {
      for (const id of ids) tries.set(id, (tries.get(id) ?? 0) + 1);
      try {
        await writeBatch(env, ids);
      } catch (error) {
        console.error("Could not write the examples of verbs", ids, error);
      }
    });
}
