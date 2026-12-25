// The help by meaning that «Подсказка» shows for a word of «Словарь»: a description of the word in
// the learned language with its Russian, and a Russian question about each sentence with the word.
// A job writes them ahead (orchestration/workflow.ts): the Tutor writes, code checks them and the
// Methodologist reviews them. A refused text is written once more; refused again, it gets an empty
// row, so the job leaves it until the instructions change. A good one stays as long as the word. A
// Material that gave a word of the call pays for it.
import type { WorkflowStep } from "cloudflare:workers";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
import { z } from "zod";
import type {
  CodeChecks,
  LanguageCode,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { dictionaryWord, dictionaryWordSource, profile, wordTask } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { plainRussianViolations, structured, words } from "../../shared/structured.ts";
import { askStructured } from "../digest/index.ts";
import { type Playbook, currentEdition, loadPlaybook } from "../playbook/index.ts";
import { languageName } from "../profiles/index.ts";
import { exampleTranslations } from "../textbook/index.ts";
import { sharesBeginning } from "./hints.ts";
import { instructions, review, sha256Hex } from "./rules.ts";
import { SENTENCE_KIND } from "./sentences.ts";
import {
  type Description,
  SENTENCE_PARTS,
  type WordHelp,
  headword,
  plain,
  tokens,
  variants,
  wholeWord,
} from "./tasks.ts";

/** What `word_task.kind` says about a description and about a question. */
const DESCRIPTION = "description";
const QUESTION = "question";

/** What `word_task.body` of a question keeps. An empty `question`: none could be written. */
interface Question {
  sentence: string;
  question: string;
}

/** The longest texts a hint shows. */
const DESCRIPTION_LIMIT = { sentences: 2, words: 16, length: 120 };
const TRANSLATION_LENGTH = 300;
const QUESTION_LENGTH = 200;

/**
 * The languages that have «Тренажёр», as in apps/web/src/shared/trainer.ts. No other one shows a
 * hint, so no money goes into its words.
 */
export const TRAINER_LANGUAGES: LanguageCode[] = ["es", "sr", "en", "de", "fr", "it"];
/** Words of one Profile that one durable step writes about. */
const BATCH = 20;
/** Tries of one word after each start of the app: every try can cost money. */
const TRIES = 3;
const tries = new Map<string, number>();

/** The help of these words, for those that have some. */
export async function storedHelp(
  d: DrizzleD1Database,
  wordIds: readonly string[],
): Promise<Map<string, WordHelp>> {
  const rows = await d
    .select({ wordId: wordTask.wordId, kind: wordTask.kind, body: wordTask.body })
    .from(wordTask)
    .where(
      and(inArray(wordTask.wordId, [...wordIds]), inArray(wordTask.kind, [DESCRIPTION, QUESTION])),
    )
    .orderBy(wordTask.id);
  const out = new Map<string, { description?: Description; questions: Map<string, string> }>();
  for (const { wordId, kind, body } of rows) {
    const help = out.get(wordId) ?? { questions: new Map<string, string>() };
    out.set(wordId, help);
    if (kind === DESCRIPTION) {
      const description = JSON.parse(body) as Description;
      if (description.text) help.description = description;
    } else {
      const { sentence, question } = JSON.parse(body) as Question;
      if (question) help.questions.set(sentence, question);
    }
  }
  return out;
}

/**
 * Statements that drop the help written from a field that a word lost: its description, written for
 * the word with its article, and the question about the removed example. The job writes help again.
 */
export function forgetHelpStatements(
  d: DrizzleD1Database,
  wordId: string,
  { article, example }: { article: boolean; example: string | null },
) {
  const ofKind = (kind: string) => and(eq(wordTask.wordId, wordId), eq(wordTask.kind, kind));
  const about = sql`json_extract(${wordTask.body}, '$.sentence') = ${example}`;
  return [
    ...(article ? [d.delete(wordTask).where(ofKind(DESCRIPTION))] : []),
    ...(example ? [d.delete(wordTask).where(and(ofKind(QUESTION), about))] : []),
  ];
}

/** A Russian text as its words are compared: «ё» counts as «е». */
const russian = (text: string) => plain(text, "ru").replaceAll("ё", "е");

/**
 * Whether a description passes the code checks: it is short, it does not give the word away and its
 * Russian does not name a translation of the word.
 */
export function passesDescription(
  { text, translation }: Description,
  { bare, translation: meanings }: { bare: string; translation: string },
  language: string,
  checks: CodeChecks,
): boolean {
  const count = words(text).length;
  const said = russian(translation);
  return (
    count > 0 &&
    count <= DESCRIPTION_LIMIT.words &&
    text.length <= DESCRIPTION_LIMIT.length &&
    text.split(/(?<=[.!?…])\s+/).filter(Boolean).length <= DESCRIPTION_LIMIT.sentences &&
    !wholeWord(plain(text, language), plain(bare, language)) &&
    !sharesBeginning(text, bare, language) &&
    // Serbian is written in Latin letters; the screen shows it in the chosen script.
    !(language === "sr" && /\p{Script=Cyrillic}/u.test(text)) &&
    /\p{Script=Cyrillic}/u.test(translation) &&
    translation.length <= TRANSLATION_LENGTH &&
    plainRussianViolations([{ text: translation, target: false }], checks).length === 0 &&
    !variants(meanings).some((v) => wholeWord(said, v) || sharesBeginning(said, v, "ru"))
  );
}

/** Whether a question passes the code checks. With no Latin letters it quotes no foreign word. */
export const passesQuestion = (question: string): boolean =>
  question.endsWith("?") &&
  question.length <= QUESTION_LENGTH &&
  /\p{Script=Cyrillic}/u.test(question) &&
  !/\p{Script=Latin}/u.test(question);

/** A word of «Словарь» with the texts it still has to get. */
interface Lacking {
  id: string;
  profileId: string;
  language: string;
  materialId: string;
  /** With its article. */
  word: string;
  bare: string;
  translation: string;
  description: boolean;
  /** The sentences with no question. */
  sentences: string[];
}

/** The words that lack a text, of all Profiles or of `ids`, the words of one Profile together. */
async function lackingWords(env: Env, ids?: readonly string[]): Promise<Lacking[]> {
  const d = drizzle(env.DB);
  const edition = await currentEdition(env);
  const rows = await d
    .select({
      id: dictionaryWord.id,
      profileId: dictionaryWord.profileId,
      language: profile.language,
      bare: dictionaryWord.word,
      article: dictionaryWord.article,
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
        inArray(profile.language, TRAINER_LANGUAGES),
        // «Тренажёр» does not ask a word marked «Знаю».
        isNull(dictionaryWord.knownAt),
        ids && inArray(dictionaryWord.id, [...ids]),
      ),
    )
    .groupBy(dictionaryWord.id)
    .orderBy(asc(dictionaryWord.profileId), asc(dictionaryWord.id));
  const texts = await d
    .select()
    .from(wordTask)
    .where(ids && inArray(wordTask.wordId, [...ids]));

  const key = (wordId: string, sentence = "") => `${wordId}\n${sentence}`;
  /** The texts that are written, or were refused under the current instructions. */
  const done = new Set<string>();
  const stored = new Map<string, string[]>();
  for (const { wordId, kind, body, playbookEdition } of texts) {
    const current = playbookEdition === edition;
    if (kind === DESCRIPTION) {
      if (current || (JSON.parse(body) as Description).text) done.add(key(wordId));
    } else if (kind === QUESTION) {
      const { sentence, question } = JSON.parse(body) as Question;
      if (current || question) done.add(key(wordId, sentence));
    } else if (kind === SENTENCE_KIND && current) {
      // A sentence of other instructions is in no task.
      const { sentence } = JSON.parse(body) as Question;
      stored.set(wordId, [...(stored.get(wordId) ?? []), sentence]);
    }
  }

  const translations = new Map<string, (example: string) => string | undefined>();
  const out: Lacking[] = [];
  for (const { article, example, bare, ...word } of rows) {
    const asked = (sentence: string) => !done.has(key(word.id, sentence));
    const sentences = new Set(stored.get(word.id)?.filter(asked));
    // «Собери предложение» is made from an example only when it is long enough and has its Russian.
    if (example && tokens(example).length >= SENTENCE_PARTS && asked(example)) {
      const find =
        translations.get(word.profileId) ?? (await exampleTranslations(d, word.profileId));
      translations.set(word.profileId, find);
      if (find(example)) sentences.add(example);
    }
    const description = !done.has(key(word.id));
    if (description || sentences.size > 0)
      out.push({
        ...word,
        bare,
        word: headword(bare, article),
        description,
        sentences: [...sentences],
      });
  }
  return out;
}

/** The words still to try. */
const wordsToTry = async (env: Env) =>
  (await lackingWords(env)).filter((w) => (tries.get(w.id) ?? 0) < TRIES);

export const hasWordsWithoutHelp = async (env: Env) => (await wordsToTry(env)).length > 0;

/** One text to write: the description of a word, or the question about `sentence`. */
interface Item {
  word: Lacking;
  sentence?: string;
  /** The text refused before. */
  refused?: string;
}

/** A written text for its item. */
interface Written {
  item: Item;
  body: Description | Question;
}

/** The Tutor's answer. `number` is the number of an item in the request. */
const written = structured(
  "WordHelp",
  z.object({
    descriptions: z.array(
      z.object({ number: z.number().int(), text: z.string(), translation: z.string() }),
    ),
    questions: z.array(z.object({ number: z.number().int(), question: z.string() })),
  }),
);

const wordBlock = ({ word, translation }: Lacking) => `Слово: ${word}\nПеревод: ${translation}`;

const itemText = ({ word, sentence, refused }: Item, number: number) =>
  [
    ...(sentence === undefined
      ? [`## Слово ${number}`, wordBlock(word)]
      : [`## Предложение ${number}`, sentence]),
    ...(refused ? [`Прошлый вариант не прошёл проверку: ${refused}`] : []),
  ].join("\n");

const writtenText = ({ item, body }: Written, number: number) =>
  "question" in body
    ? `## Вопрос ${number}\nПредложение: ${body.sentence}\nВопрос: ${body.question}`
    : `## Описание ${number}\n${wordBlock(item.word)}\nОписание: ${body.text}\nПеревод описания: ${body.translation}`;

const request = (blocks: readonly string[]) => `Описания слов.\n\n${blocks.join("\n\n")}`;

/** Keeps these texts. An item with an empty text was refused. */
async function save(env: Env, edition: string, texts: readonly Written[]): Promise<void> {
  if (texts.length === 0) return;
  const d = drizzle(env.DB);
  // A Material may have been deleted while the models answered, and its words with it.
  const left = await d
    .select({ id: dictionaryWord.id })
    .from(dictionaryWord)
    .where(inArray(dictionaryWord.id, [...new Set(texts.map((t) => t.item.word.id))]));
  const kept = new Set(left.map((w) => w.id));
  const rows = await Promise.all(
    texts
      .filter((t) => kept.has(t.item.word.id))
      .map(async ({ item: { word, sentence = null }, body }) => {
        const kind = sentence === null ? DESCRIPTION : QUESTION;
        return {
          id: await sha256Hex([word.id, kind, sentence, edition]),
          wordId: word.id,
          kind,
          body: JSON.stringify(body),
          sourceHash: await sha256Hex([word.language, word.bare, word.translation, sentence]),
          playbookEdition: edition,
        };
      }),
  );
  const [first, ...rest] = rows.map((row) => d.insert(wordTask).values(row).onConflictDoNothing());
  if (first) await d.batch([first, ...rest]);
}

/**
 * One call of the Tutor and one of the Methodologist for these items. Stores the good texts and
 * returns the refused items. Throws when a model gives no answer.
 */
async function writeOnce(
  env: Env,
  edition: string,
  p: Playbook,
  items: readonly Item[],
): Promise<Item[]> {
  const { language, materialId } = items[0]!.word;
  const name = languageName(language as LanguageCode);
  const answer = await askStructured(
    env,
    materialId,
    "describeWords",
    written,
    "описаний слов",
    instructions(p, "tutor", name),
    request(items.map((item, i) => itemText(item, i + 1))),
  );
  const tried = items.map((item, i) => {
    const { word, sentence } = item;
    if (sentence === undefined) {
      const found = answer.descriptions.find((d) => d.number === i + 1);
      const body = { text: found?.text.trim() ?? "", translation: found?.translation.trim() ?? "" };
      return { item, body, fits: passesDescription(body, word, language, p.checks) };
    }
    const question = answer.questions.find((q) => q.number === i + 1)?.question.trim() ?? "";
    return { item, body: { sentence, question }, fits: passesQuestion(question) };
  });
  const candidates = tried.filter((t) => t.fits);
  const passed =
    candidates.length > 0
      ? await review(
          env,
          materialId,
          "reviewDescriptions",
          p,
          name,
          request(candidates.map((c, i) => writtenText(c, i + 1))),
        )
      : new Set<number>();
  const good = candidates.filter((_, i) => passed.has(i + 1));
  await save(env, edition, good);
  return tried
    .filter((t) => !good.includes(t))
    .map(({ item, body }) => ({
      ...item,
      refused: "question" in body ? body.question : body.text,
    }));
}

/** Writes the texts these words of one Profile lack; the refused ones once more. */
async function writeBatch(env: Env, ids: readonly string[]): Promise<void> {
  const items = (await lackingWords(env, ids)).flatMap((word): Item[] => [
    ...(word.description ? [{ word }] : []),
    ...word.sentences.map((sentence) => ({ word, sentence })),
  ]);
  if (items.length === 0) return;
  const edition = await currentEdition(env);
  const p = await loadPlaybook(env, edition);
  const refused = await writeOnce(env, edition, p, items);
  if (refused.length === 0) return;
  const again = await writeOnce(env, edition, p, refused);
  await save(
    env,
    edition,
    again.map((item) => ({
      item,
      body:
        item.sentence === undefined
          ? { text: "", translation: "" }
          : { sentence: item.sentence, question: "" },
    })),
  );
}

/** The ids of these words in batches of one Profile each. */
export function batched(words: readonly { id: string; profileId: string }[]): string[][] {
  const out: { id: string; profileId: string }[][] = [];
  for (const word of words) {
    const last = out.at(-1);
    if (last && last.length < BATCH && last[0]!.profileId === word.profileId) last.push(word);
    else out.push([word]);
  }
  return out.map((batch) => batch.map((w) => w.id));
}

/**
 * Writes the help of every word that lacks it, one durable step for each batch. A step is never
 * retried: a later run takes a failed word again, a few times after each start of the app. It does
 * not throw on a failure, so one batch does not stop the others.
 */
export async function writeWordHelp(env: Env, step: Pick<WorkflowStep, "do">): Promise<void> {
  const batches = await step.do("words without help", async () => batched(await wordsToTry(env)));
  for (const ids of batches)
    await step.do(`help of ${ids[0]}`, { retries: { limit: 0, delay: 0 } }, async () => {
      for (const id of ids) tries.set(id, (tries.get(id) ?? 0) + 1);
      try {
        await writeBatch(env, ids);
      } catch (error) {
        console.error("Could not write the help of words", ids, error);
      }
    });
}
