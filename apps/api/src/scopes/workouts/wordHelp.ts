// The help that «Подсказка» shows for a word of «Словарь»: a word with the same root, a description
// of the word in the learned language with its Russian, and a Russian question about each sentence
// with the word. A job writes them ahead (orchestration/workflow.ts): the Tutor writes, code checks
// them and the Methodologist reviews them. A refused description or question is written once more;
// refused again, it gets an empty row, so the job leaves it until the instructions change. A link is
// asked for once: a word with no good one gets an empty row for good (ADR 0039). A good text stays as
// long as the word. A Material that gave a word of the call pays for it.
import type { WorkflowStep } from "cloudflare:workers";
import { cyrillicToLatin } from "@airepetitor/formats/serbian";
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
import { wholeWord } from "../../shared/wholeWord.ts";
import { askStructured } from "../digest/index.ts";
import { tutorModel } from "../../shared/models/roles.ts";
import { type Playbook, currentEdition, loadPlaybook } from "../playbook/index.ts";
import { languageName } from "../profiles/index.ts";
import { exampleTranslations, openLessonIds } from "../textbook/index.ts";
import { sharesBeginning } from "./hints.ts";
import { instructions, review, sha256Hex } from "./rules.ts";
import { SENTENCE_KIND } from "./sentences.ts";
import {
  type Description,
  type Link,
  SENTENCE_PARTS,
  type WordHelp,
  headword,
  plain,
  tokens,
  variants,
} from "./tasks.ts";

/** What `word_task.kind` says about a description, a question and a link. */
const DESCRIPTION = "description";
const QUESTION = "question";
const LINK = "link";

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
      and(
        inArray(wordTask.wordId, [...wordIds]),
        inArray(wordTask.kind, [DESCRIPTION, QUESTION, LINK]),
      ),
    )
    .orderBy(wordTask.id);
  const out = new Map<string, WordHelp & { questions: Map<string, string> }>();
  for (const { wordId, kind, body } of rows) {
    const help = out.get(wordId) ?? { questions: new Map<string, string>() };
    out.set(wordId, help);
    if (kind === LINK) {
      const link = JSON.parse(body) as Link;
      if (link.word) help.link = link;
    } else if (kind === DESCRIPTION) {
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

const pairs = (list: string) => list.split(" ").map((p) => p.split(":") as [string, string]);
/** Russian letters in Latin ones, as they sound. */
const ROMAN = new Map(
  pairs(
    "а:a б:b в:v г:g д:d е:e ё:e ж:zh з:z и:i й:y к:k л:l м:m н:n о:o п:p р:r с:s т:t у:u ф:f " +
      "х:h ц:ts ч:ch ш:sh щ:shch ъ: ы:y ь: э:e ю:yu я:ya",
  ),
);
/** The same for the letters Serbian has not, as Serbian Latin would write them. */
const SERBIAN_ROMAN = new Map([...ROMAN, ...pairs("й:j щ:sc ы:i ю:ju я:ja")]);

/** A word as its sound is compared: lower case, Latin letters, no accents. */
function sounds(text: string, language: string): string {
  const roman = language === "sr" ? SERBIAN_ROMAN : ROMAN;
  // The letters are replaced before the accents go: «й» and «ё» are letters with an accent.
  return (language === "sr" ? cyrillicToLatin(text) : text.normalize("NFC"))
    .toLowerCase()
    .replace(/\p{Script=Cyrillic}/gu, (letter) => roman.get(letter) ?? letter)
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
}

/** The number of letters to add, drop or change to make `b` from `a`. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next.push(
        Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)),
      );
    row = next;
  }
  return row[b.length]!;
}

/** Two words are almost the same when they differ in this part of the longer one, or in less. */
const ALMOST_SAME = 0.3;

/**
 * Whether a word named as a link passes the code checks: it is one word in the letters of its
 * language, and it is not almost the word itself, or a part of it, so it does not give the answer
 * away. A Learner of English gets no related word in English: such a word is a `learned` one.
 */
export function passesLink(
  { language: of, word }: Link,
  { bare }: { bare: string },
  language: string,
): boolean {
  const letters =
    of === "ru" ? /^[\p{Script=Cyrillic}\p{M}-]+$/u : /^[\p{Script=Latin}\p{M}'’-]+$/u;
  if (!letters.test(word) || (of === "en" && language === "en")) return false;
  const named = sounds(word, language);
  return [bare, ...bare.split(/[\s'’]+/)].filter(Boolean).every((part) => {
    const answer = sounds(part, language);
    return distance(named, answer) > ALMOST_SAME * Math.max(named.length, answer.length);
  });
}

/** A word as it is looked up in «Словарь»: a Serbian one in Latin letters. */
const lookedUp = (word: string, language: string) =>
  (language === "sr" ? cyrillicToLatin(word) : word.normalize("NFC")).toLowerCase();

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
  /** Whether no link was looked for yet. */
  link: boolean;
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
        inArray(dictionaryWordSource.materialId, openLessonIds(d)),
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
  /** The words a link was looked for, found or not. */
  const linked = new Set<string>();
  const stored = new Map<string, string[]>();
  for (const { wordId, kind, body, playbookEdition } of texts) {
    const current = playbookEdition === edition;
    if (kind === LINK) {
      linked.add(wordId);
    } else if (kind === DESCRIPTION) {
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
    const link = !linked.has(word.id);
    if (description || link || sentences.size > 0)
      out.push({
        ...word,
        bare,
        word: headword(bare, article),
        description,
        link,
        sentences: [...sentences],
      });
  }
  return out;
}

/** The words still to try. */
const wordsToTry = async (env: Env) =>
  (await lackingWords(env)).filter((w) => (tries.get(w.id) ?? 0) < TRIES);

export const hasWordsWithoutHelp = async (env: Env) => (await wordsToTry(env)).length > 0;

/** What one block of a request asks for: texts about a word, or the question about `sentence`. */
interface Item {
  word: Lacking;
  sentence?: string;
  description?: boolean;
  link?: boolean;
  /** The text refused before. */
  refused?: string;
}

/** A written text for its word. */
interface Written {
  word: Lacking;
  kind: string;
  body: Description | Question | Link;
}

/** A description or a question as the Tutor wrote it, and whether it passes the code checks. */
type Tried = Written & { body: Description | Question; fits: boolean };

/** The Tutor's answer. `number` is the number of an item in the request. */
const written = structured(
  "WordHelp",
  z.object({
    descriptions: z.array(
      z.object({ number: z.number().int(), text: z.string(), translation: z.string() }),
    ),
    questions: z.array(z.object({ number: z.number().int(), question: z.string() })),
    links: z.array(
      z.object({
        number: z.number().int(),
        bases: z.array(z.string()),
        related: z.object({ language: z.enum(["ru", "en"]), word: z.string() }).optional(),
      }),
    ),
  }),
);

const wordBlock = ({ word, translation }: Lacking) => `Слово: ${word}\nПеревод: ${translation}`;

const itemText = ({ word, sentence, description, refused }: Item, number: number) =>
  [
    ...(sentence === undefined
      ? [`## Слово ${number}`, wordBlock(word)]
      : [`## Предложение ${number}`, sentence]),
    ...(sentence === undefined && !description ? ["Нужна только ссылка на слово."] : []),
    ...(refused ? [`Прошлый вариант не прошёл проверку: ${refused}`] : []),
  ].join("\n");

/** A written text as the Methodologist reads it. `known` are the words of «Словарь». */
function writtenText({ word, body }: Written, number: number, known: ReadonlySet<string>): string {
  if ("question" in body)
    return `## Вопрос ${number}\nПредложение: ${body.sentence}\nВопрос: ${body.question}`;
  if ("text" in body)
    return `## Описание ${number}\n${wordBlock(word)}\nОписание: ${body.text}\nПеревод описания: ${body.translation}`;
  const of = body.language === "learned" ? word.language : body.language;
  const inDictionary = body.language === "learned" && known.has(lookedUp(body.word, word.language));
  return [
    `## Ссылка ${number}`,
    wordBlock(word),
    `Названное слово: ${body.word}`,
    `Язык названного слова: ${languageName(of as LanguageCode)}`,
    ...(inDictionary ? ["Это слово есть в «Словаре» Ученика."] : []),
  ].join("\n");
}

const request = (blocks: readonly string[]) => `Описания слов.\n\n${blocks.join("\n\n")}`;

/** Keeps these texts. An item with an empty text was refused. */
async function save(env: Env, edition: string, texts: readonly Written[]): Promise<void> {
  if (texts.length === 0) return;
  const d = drizzle(env.DB);
  // A Material may have been deleted while the models answered, and its words with it.
  const left = await d
    .select({ id: dictionaryWord.id })
    .from(dictionaryWord)
    .where(inArray(dictionaryWord.id, [...new Set(texts.map((t) => t.word.id))]));
  const kept = new Set(left.map((w) => w.id));
  const rows = await Promise.all(
    texts
      .filter((t) => kept.has(t.word.id))
      .map(async ({ word, kind, body }) => {
        const sentence = "sentence" in body ? body.sentence : null;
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

/** The words of «Словарь» of a Profile, as `lookedUp` gives them. */
async function dictionaryOf(env: Env, { profileId, language }: Lacking): Promise<Set<string>> {
  const rows = await drizzle(env.DB)
    .select({ word: dictionaryWord.word })
    .from(dictionaryWord)
    .where(eq(dictionaryWord.profileId, profileId));
  return new Set(rows.map((r) => lookedUp(r.word, language)));
}

/**
 * The one link to keep of those that passed, the bases first, in the order the Tutor named them: a
 * base that is a word of «Словарь», else the first base, else the related word. None: an empty one.
 */
function chosenLink(passed: readonly Link[], language: string, known: ReadonlySet<string>): Link {
  return (
    passed.find((l) => l.language === "learned" && known.has(lookedUp(l.word, language))) ??
    passed[0] ?? { language: "learned", word: "" }
  );
}

/** The links that the Tutor named for the word of one block, the bases first. */
function named(found?: { bases: string[]; related?: Link }): Link[] {
  const { bases = [], related } = found ?? {};
  return [
    ...bases.slice(0, 2).map((word): Link => ({ language: "learned", word })),
    ...(related ? [related] : []),
  ].map((link) => ({ ...link, word: link.word.trim() }));
}

/**
 * One call of the Tutor and one of the Methodologist for these items. Stores the good texts and, for
 * each word asked for a link, the chosen one or an empty one. Returns the refused descriptions and
 * questions. When a model gives no answer, it throws and stores nothing.
 */
async function writeOnce(
  env: Env,
  edition: string,
  p: Playbook,
  items: readonly Item[],
): Promise<Item[]> {
  const first = items[0]!.word;
  const { language, materialId } = first;
  const name = languageName(language as LanguageCode);
  const answer = await askStructured(
    env,
    tutorModel(env),
    materialId,
    "describeWords",
    written,
    "описаний слов",
    instructions(p, "tutor", name),
    request(items.map((item, i) => itemText(item, i + 1))),
  );
  const tried = items.flatMap((item, i): Tried[] => {
    const { word, sentence, description } = item;
    if (sentence !== undefined) {
      const question = answer.questions.find((q) => q.number === i + 1)?.question.trim() ?? "";
      const body = { sentence, question };
      return [{ word, kind: QUESTION, body, fits: passesQuestion(question) }];
    }
    if (!description) return [];
    const found = answer.descriptions.find((d) => d.number === i + 1);
    const body = { text: found?.text.trim() ?? "", translation: found?.translation.trim() ?? "" };
    const fits = passesDescription(body, word, language, p.checks);
    return [{ word, kind: DESCRIPTION, body, fits }];
  });
  /** For each word asked for a link, those that pass the code checks. */
  const links = items.flatMap(({ word, link }, i) => {
    if (!link) return [];
    const texts = named(answer.links.find((l) => l.number === i + 1))
      .filter((body) => passesLink(body, word, language))
      .map((body) => ({ word, kind: LINK, body }));
    return [{ word, texts }];
  });
  const candidates = [...tried.filter((t) => t.fits), ...links.flatMap((l) => l.texts)];
  const known = links.length > 0 ? await dictionaryOf(env, first) : new Set<string>();
  const passed =
    candidates.length > 0
      ? await review(
          env,
          materialId,
          "reviewDescriptions",
          p,
          name,
          request(candidates.map((c, i) => writtenText(c, i + 1, known))),
        )
      : new Set<number>();
  const good = new Set<Written>(candidates.filter((_, i) => passed.has(i + 1)));
  await save(env, edition, [
    ...tried.filter((t) => good.has(t)),
    ...links.map(({ word, texts }) => {
      const kept = texts.filter((t) => good.has(t)).map((t) => t.body);
      return { word, kind: LINK, body: chosenLink(kept, language, known) };
    }),
  ]);
  return tried
    .filter((t) => !good.has(t))
    .map(({ word, body }) =>
      "question" in body
        ? { word, sentence: body.sentence, refused: body.question }
        : { word, description: true, refused: body.text },
    );
}

/** Writes the texts these words of one Profile lack; the refused ones once more. */
async function writeBatch(env: Env, ids: readonly string[]): Promise<void> {
  const items = (await lackingWords(env, ids)).flatMap((word): Item[] => {
    const { description, link } = word;
    return [
      ...(description || link ? [{ word, description, link }] : []),
      ...word.sentences.map((sentence) => ({ word, sentence })),
    ];
  });
  if (items.length === 0) return;
  const edition = await currentEdition(env);
  const p = await loadPlaybook(env, edition);
  const refused = await writeOnce(env, edition, p, items);
  if (refused.length === 0) return;
  const again = await writeOnce(env, edition, p, refused);
  await save(
    env,
    edition,
    again.map(({ word, sentence }) =>
      sentence === undefined
        ? { word, kind: DESCRIPTION, body: { text: "", translation: "" } }
        : { word, kind: QUESTION, body: { sentence, question: "" } },
    ),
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
