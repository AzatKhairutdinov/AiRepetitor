// The Dictionary of a Profile: Topics → words, one record for a word. Reading it for the Learner,
// and what a Textbook edit does with it: the Code Checks of its words, their text for the models and
// the statements that add them and forget a deleted Material. Which Materials gave a word is not
// shown to the Learner. It also has two jobs done once on stored data: they move the old word Topics
// of the Textbook into the Dictionary, and remove the wrong fields of words saved before the rules.
// A third one, the sort of the words in old Topics, is in `sortWords.ts`.
import type { WorkflowStep } from "cloudflare:workers";
import { and, asc, eq, inArray, notExists } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
import { z } from "zod";
import type {
  Dictionary,
  Digest,
  DigestExample,
  DigestTable,
  LanguageCode,
  RuleView,
  TextbookDictionaryWord,
  TextbookEdit,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import {
  dictionaryTopic,
  dictionaryWord,
  dictionaryWordSource,
  material,
  materialDigest,
  profile,
  setting,
  textbookAngle,
  textbookEntry,
  textbookEntrySource,
  textbookTopic,
} from "../../db/schema.ts";
import { askStructured, digestText, exceptionLines, fill, sheetLines } from "../digest/index.ts";
import { embeddedPlaybook } from "../playbook/index.ts";
import { languageName } from "../profiles/index.ts";
import type { Env } from "../../shared/env.ts";
import { structured, words } from "../../shared/structured.ts";
import { FIXED_TOPICS, TOPIC_GROUPS, UNSORTED_TOPIC } from "./topics.ts";
import { cleanWord, modelWordSchema } from "./wordFields.ts";

/**
 * The words of an edit. An edit from before the Dictionary (stored, or the result of a Workflow
 * step that ran then) has no list.
 */
export const dictionaryWordsOf = (edit: TextbookEdit): TextbookDictionaryWord[] =>
  edit.dictionaryWords ?? [];

// --- The parts of an edit -----------------------------------------------------------------------

/**
 * One part of an edit: a line of the edit text and the piece of the edit it shows. A remark is
 * about the lines its quote is found in, and `trim.ts` removes their pieces.
 */
export interface EditPart {
  /** Where the piece stands, «createEntries.0.rule.1». Null for a line that shows none. */
  path: string | null;
  line: string;
  /** The values the line shows: a quote equal to one of them names this piece. */
  values?: readonly string[];
  /** A value with its word, «la mesa»: it names the piece when no value is the quote. */
  withWord?: string;
  /** An edit with only what the line shows, for the plain-Russian check. */
  own?: object;
}

/** A Code Check violation of an edit and the piece of the edit it names. */
export interface Violation {
  message: string;
  path: string;
  /** For a new Topic that repeats another one: the ref or short id of that one. */
  sameAs?: string;
}

// --- One spelling of words, Topic titles and translations ---------------------------------------

const spaced = (s: string) => s.normalize("NFC").trim().replace(/\s+/g, " ");

/** Lower case with one apostrophe, to compare spellings; the length stays. */
export const folded = (s: string) => s.toLowerCase().replaceAll("’", "'");

/** The word without the article written before it: «la mesa» with the article «la» is «mesa». */
export function bareWord(word: string, article = ""): string {
  const text = spaced(word);
  const before = spaced(article);
  if (!before) return text;
  const head = /['’]$/.test(before) ? before : `${before} `;
  return folded(text).startsWith(folded(head)) ? text.slice(head.length).trim() : text;
}

const titleKey = (title: string) => folded(spaced(title)).replaceAll("ё", "е");

const variants = (translation: string) =>
  translation
    .split(/[;,]/)
    .map((v) => v.trim())
    .filter(Boolean);

/** The known translations and after them the new ones, joined by «; ». */
function joinTranslations(known: string, added: string): string {
  const have = new Set(variants(known).map(titleKey));
  return [known, ...variants(added).filter((v) => !have.has(titleKey(v)))].join("; ");
}

// --- The Dictionary as stored -------------------------------------------------------------------

/** The reads of the Dictionary of a Profile, for one D1 batch: Topics, then words. */
export function dictionaryStatements(d: DrizzleD1Database, profileId: string) {
  return [
    d
      .select()
      .from(dictionaryTopic)
      .where(eq(dictionaryTopic.profileId, profileId))
      .orderBy(asc(dictionaryTopic.position)),
    d.select().from(dictionaryWord).where(eq(dictionaryWord.profileId, profileId)),
  ] as const;
}

/** Rows of the Dictionary of a Profile, as `dictionaryStatements` reads them. */
export interface DictionaryRows {
  topics: (typeof dictionaryTopic.$inferSelect)[];
  words: (typeof dictionaryWord.$inferSelect)[];
}

/** The place of a Topic on the screen: «Разобрать», the fixed Topics, then the older ones. */
function place({ key }: DictionaryRows["topics"][number]): number {
  if (key === UNSORTED_TOPIC.key) return -1;
  const at = FIXED_TOPICS.findIndex((t) => t.key === key);
  return at < 0 ? FIXED_TOPICS.length : at;
}

/**
 * The Topics as the Learner sees them: by their place, older ones in the order they were made. Two
 * stored Topics with one title are one.
 */
function shownTopics(topics: DictionaryRows["topics"]) {
  const shown = new Map<string, { id: string; title: string; unsorted?: true; rows: string[] }>();
  for (const t of topics.toSorted((a, b) => place(a) - place(b))) {
    const one = shown.get(titleKey(t.title)) ?? {
      id: t.id,
      title: t.title,
      ...(t.key === UNSORTED_TOPIC.key ? { unsorted: true as const } : {}),
      rows: [],
    };
    one.rows.push(t.id);
    shown.set(titleKey(t.title), one);
  }
  return [...shown.values()];
}

/**
 * The Learner's Dictionary: its Topics, their words in alphabetical order, and the fixed Topics a
 * word can be moved to. Which Materials gave a word is not part of it. Null when the Profile is not
 * this Learner's.
 */
export async function getDictionary(
  env: Env,
  userId: string,
  profileId: string,
): Promise<Dictionary | null> {
  const d = drizzle(env.DB);
  const [owned] = await d
    .select({ language: profile.language })
    .from(profile)
    .where(and(eq(profile.id, profileId), eq(profile.userId, userId)));
  if (!owned) return null;
  const [topics, rows] = await d.batch(dictionaryStatements(d, profileId));
  // By the rules of the learned language. SQLite compares character codes: «árbol» after «zapato».
  const alphabet = new Intl.Collator(owned.language);
  return {
    choices: TOPIC_GROUPS.map((group) => ({ title: group.title, topics: [...group.topics] })),
    topics: shownTopics(topics)
      .map(({ rows: ids, ...topic }) => ({
        ...topic,
        words: rows
          .filter((w) => ids.includes(w.topicId))
          .sort((a, b) => alphabet.compare(a.wordKey, b.wordKey))
          .map((w) => ({
            id: w.id,
            word: w.word,
            translation: w.translation,
            ...(w.article ? { article: w.article } : {}),
            ...(w.preposition ? { preposition: w.preposition } : {}),
            ...(w.example ? { example: w.example } : {}),
            ...(w.knownAt ? { known: true } : {}),
            ...(w.form ? { form: w.form } : {}),
          })),
      }))
      .filter((t) => t.words.length > 0),
  };
}

// --- The words of a Textbook edit ---------------------------------------------------------------

/** The words of a text in a row, to find a phrase in it word for word. */
const phrase = (s: string) => ` ${words(s.normalize("NFC")).join(" ").toLowerCase()} `;

/**
 * Where a sentence of the Digest text ends: at its marks, and between the fields that the text puts
 * in one line (a phrase and its Russian, a mistake and its correction, the cells of a row).
 */
const SENTENCE_END = /[.!?…]| [—→|] /;

/** The example is the sentence without one run of words between its start and its end. */
function shortens(example: readonly string[], sentence: readonly string[]): boolean {
  if (example.length < 2 || example.length >= sentence.length) return false;
  let start = 0;
  while (start < example.length && example[start] === sentence[start]) start++;
  let end = 0;
  while (end < example.length && example.at(-1 - end) === sentence.at(-1 - end)) end++;
  return start > 0 && end > 0 && start + end >= example.length;
}

/**
 * Finds how the Digest has an example: `whole`, as an unbroken piece of a line, or `shortened`, as
 * one of its sentences with the middle left out. Null when it has neither.
 */
function exampleFinder(digest: Digest): (example: string) => "whole" | "shortened" | null {
  // Stars mark the changing part of a table cell, inside a word.
  const lines = digestText(digest).replaceAll("*", "").split("\n");
  const whole = lines.map(phrase);
  const sentences = lines.flatMap((line) => line.split(SENTENCE_END)).map((s) => words(phrase(s)));
  return (example) => {
    const wanted = phrase(example);
    if (whole.some((line) => line.includes(wanted))) return "whole";
    return sentences.some((s) => shortens(words(wanted), s)) ? "shortened" : null;
  };
}

/** The word examples of an edit that leave out the middle of a sentence of the Digest. */
export function shortenedExamples(edit: TextbookEdit, digest: Digest): string[] {
  const find = exampleFinder(digest);
  const examples = dictionaryWordsOf(edit).flatMap((w) => w.example ?? []);
  return [...new Set(examples)].filter((example) => find(example) === "shortened");
}

/** Code Check violations of the words of an edit in Russian; empty when they pass. */
export function wordViolations(edit: TextbookEdit, digest: Digest): Violation[] {
  const v: Violation[] = [];
  const find = exampleFinder(digest);
  const seen = new Set<string>();
  for (const [i, item] of dictionaryWordsOf(edit).entries()) {
    const word = bareWord(item.word, item.article);
    const name = `«${word}»`;
    const path = `dictionaryWords.${i}`;
    const add = (message: string, at = path) => v.push({ message, path: at });
    if (!word) add("В словах для Словаря есть пустое слово: впишите его или уберите запись.");
    if (!item.translation.trim()) add(`У слова ${name} нет перевода.`);
    if (word && seen.has(folded(word)))
      add(`Слово ${name} названо для Словаря дважды: оставьте одну запись.`);
    seen.add(folded(word));
    if (item.example && words(item.example).length && !find(item.example))
      add(
        `Пример слова ${name} не стоит дословно в Конспекте: «${item.example}». Возьмите фразу из Конспекта или уберите пример.`,
        `${path}.example`,
      );
  }
  return v;
}

/** The Dictionary words of an edit as the parts of its text, for the Methodologist. */
export function wordParts(edit: TextbookEdit): EditPart[] {
  const added = dictionaryWordsOf(edit);
  if (!added.length) return [];
  return [
    { path: null, line: "" },
    { path: null, line: "## Слова для Словаря" },
    ...added.flatMap((w, i) => {
      const path = `dictionaryWords.${i}`;
      const bare = bareWord(w.word, w.article);
      const field = (
        key: "article" | "preposition" | "example",
        label: string,
        withWord?: string,
      ): EditPart[] => {
        const value = w[key];
        if (!value) return [];
        return [
          {
            path: `${path}.${key}`,
            line: `  - ${label} у «${w.word}»: ${value}`,
            values: [value],
            ...(withWord ? { withWord } : {}),
            own: { dictionaryWords: [{ [key]: value, translation: "" }] },
          },
        ];
      };
      const { topic, word, translation } = w;
      const under = topic ? `Тема «${topic}»` : "без темы";
      return [
        {
          path,
          line: `- ${under}: ${word} — ${translation}`,
          values: [...(topic ? [topic] : []), word, translation, `${word} — ${translation}`],
          own: { dictionaryWords: [{ topic, word, translation }] },
        },
        ...field("article", "артикль", `${w.article} ${bare}`),
        ...field("preposition", "предлог", `${bare} ${w.preposition}`),
        ...field("example", "пример"),
      ];
    }),
  ];
}

/** The Topic a new word goes into. */
interface TopicChoice {
  title: string;
  /** None for a Topic that keeps the title of an old word Topic of the Textbook. */
  key?: string;
}

/** The fixed Topic a model named; «Разобрать» for no name or another one. */
export const chosenTopic = (name = ""): TopicChoice =>
  FIXED_TOPICS.find((t) => titleKey(t.title) === titleKey(name)) ?? UNSORTED_TOPIC;

/** What tells whether a stored Topic is the chosen one: its key, else its title. */
const slot = ({ key, title }: { key?: string | null; title: string }) =>
  key ?? `title:${titleKey(title)}`;

/** A word for the Dictionary with the Materials that give it and their Digests. */
type SourcedWord = Omit<TextbookDictionaryWord, "topic"> & {
  topic: TopicChoice;
  materialIds: readonly string[];
  digests: readonly Digest[];
};

/**
 * The ids of the stored Topics of a Profile. `idOf` gives the Topic of a choice; for a Topic not
 * stored yet it adds to `statements` the one that makes it.
 */
export function topicIdsOf(
  d: DrizzleD1Database,
  topics: DictionaryRows["topics"],
  profileId: string,
  statements: BatchItem<"sqlite">[],
) {
  const ids = new Map(topics.map((t) => [slot(t), t.id]));
  let position = Math.max(-1, ...topics.map((t) => t.position)) + 1;
  const idOf = (topic: TopicChoice) => {
    let id = ids.get(slot(topic));
    if (!id) {
      id = crypto.randomUUID();
      ids.set(slot(topic), id);
      statements.push(
        d.insert(dictionaryTopic).values({
          id,
          profileId,
          key: topic.key,
          title: spaced(topic.title),
          position: position++,
        }),
      );
    }
    return id;
  };
  return { ids, idOf };
}

/**
 * The statements that put words into the Dictionary, for one D1 batch with what brought them. A
 * known word gets what it lacks: a new translation, the article, the preposition, the example. It
 * keeps its Topic; only a word in «Разобрать» can get a fixed one. A Topic is made when a word needs
 * it.
 */
export function addWordStatements(
  d: DrizzleD1Database,
  rows: DictionaryRows,
  added: readonly SourcedWord[],
  { profileId, language }: { profileId: string; language: LanguageCode },
) {
  const known = new Map(rows.words.map((w) => [folded(w.wordKey), w]));

  const statements: BatchItem<"sqlite">[] = [];
  const { ids: topicIds, idOf: topicId } = topicIdsOf(d, rows.topics, profileId, statements);
  for (const sourced of added) {
    // Again here: an edit that a Workflow saved before the rules is not clean.
    const item = cleanWord(sourced, language, sourced.digests);
    const word = bareWord(item.word, item.article);
    const key = folded(word);
    const old = known.get(key);
    const sorted =
      !!old &&
      old.topicId === topicIds.get(UNSORTED_TOPIC.key) &&
      !!item.topic.key &&
      item.topic.key !== UNSORTED_TOPIC.key;
    const filled = {
      translation: old
        ? joinTranslations(old.translation, item.translation)
        : item.translation.trim(),
      article: old?.article ?? (item.article?.trim() || null),
      preposition: old?.preposition ?? (item.preposition?.trim() || null),
      example: old?.example ?? (item.example?.trim() || null),
    };
    const row = {
      id: old?.id ?? crypto.randomUUID(),
      profileId,
      topicId: old && !sorted ? old.topicId : topicId(item.topic),
      word: old?.word ?? word,
      wordKey: key,
      ...filled,
      // A later lesson keeps the mark «Знаю»: a conflict writes only `filled`.
      knownAt: old?.knownAt ?? null,
      // A job writes it (verbForms.ts). A new lesson keeps the form of a known word.
      form: old?.form ?? null,
    };
    known.set(key, row);
    if (sorted)
      statements.push(
        d
          .update(dictionaryWord)
          .set({ topicId: row.topicId })
          // Only while the word is still in «Разобрать».
          .where(and(eq(dictionaryWord.id, old.id), eq(dictionaryWord.topicId, old.topicId))),
      );
    statements.push(
      d
        .insert(dictionaryWord)
        .values(row)
        .onConflictDoUpdate({
          target: [dictionaryWord.profileId, dictionaryWord.wordKey],
          set: filled,
        }),
      ...item.materialIds.map((materialId) =>
        d.insert(dictionaryWordSource).values({ wordId: row.id, materialId }).onConflictDoNothing(),
      ),
    );
  }
  return statements;
}

/**
 * Statements that drop the words of a Profile no Material gives any more, then its Topics left with
 * no word. They run after a Material's delete, whose cascade removed its source marks.
 */
export function forgetWordStatements(d: DrizzleD1Database, profileId: string) {
  return [
    d
      .delete(dictionaryWord)
      .where(
        and(
          eq(dictionaryWord.profileId, profileId),
          notExists(
            d
              .select({ x: dictionaryWordSource.wordId })
              .from(dictionaryWordSource)
              .where(eq(dictionaryWordSource.wordId, dictionaryWord.id)),
          ),
        ),
      ),
    d
      .delete(dictionaryTopic)
      .where(
        and(
          eq(dictionaryTopic.profileId, profileId),
          notExists(
            d
              .select({ x: dictionaryWord.id })
              .from(dictionaryWord)
              .where(eq(dictionaryWord.topicId, dictionaryTopic.id)),
          ),
        ),
      ),
  ] as const;
}

// --- The old word Topics of the Textbook (ADR 0023) ---------------------------------------------

/** The key of the Section «Лексика по темам», which the Textbook no longer has. */
const OLD_SECTION = "vocabulary";

/** Tries of one old Topic after each start of the app: every try can cost money. */
const MOVE_TRIES = 3;
const tries = new Map<string, number>();

/** The old Topics still to try, in the order of the Textbook. */
async function oldTopics(env: Env): Promise<string[]> {
  const rows = await drizzle(env.DB)
    .select({ id: textbookTopic.id })
    .from(textbookTopic)
    .where(eq(textbookTopic.section, OLD_SECTION))
    .orderBy(asc(textbookTopic.position));
  return rows.map((r) => r.id).filter((id) => (tries.get(id) ?? 0) < MOVE_TRIES);
}

export const hasOldVocabulary = async (env: Env) => (await oldTopics(env)).length > 0;

/** The Tutor's answer: the words of one old Topic, each with the id of its Entry. */
const movedWords = structured(
  "moveWords",
  z.object({
    words: z.array(modelWordSchema.omit({ topic: true }).extend({ entry: z.string() })),
  }),
);

/** An old Topic, its Entries each with the Materials that gave it. Null when the Topic is gone. */
async function readOldTopic(d: DrizzleD1Database, topicId: string) {
  const entryIds = d
    .select({ id: textbookEntry.id })
    .from(textbookEntry)
    .where(eq(textbookEntry.topicId, topicId));
  const [[topic], entries, angles, sources] = await d.batch([
    d
      .select({
        title: textbookTopic.title,
        profileId: textbookTopic.profileId,
        language: profile.language,
      })
      .from(textbookTopic)
      .innerJoin(profile, eq(profile.id, textbookTopic.profileId))
      .where(eq(textbookTopic.id, topicId)),
    d
      .select()
      .from(textbookEntry)
      .where(eq(textbookEntry.topicId, topicId))
      .orderBy(asc(textbookEntry.position)),
    d.select().from(textbookAngle).where(inArray(textbookAngle.entryId, entryIds)),
    d.select().from(textbookEntrySource).where(inArray(textbookEntrySource.entryId, entryIds)),
  ]);
  if (!topic) return null;
  return {
    ...topic,
    entries: entries.map((e, i) => {
      const own = angles.filter((a) => a.entryId === e.id);
      const from = [...sources.filter((s) => s.entryId === e.id), ...own].map((r) => r.materialId);
      return { ...e, key: `E${i + 1}`, angles: own, materialIds: [...new Set(from)] };
    }),
  };
}

/** An old Topic as the Tutor reads it. */
const oldTopicText = (topic: NonNullable<Awaited<ReturnType<typeof readOldTopic>>>) =>
  [
    `# Тема «${topic.title}»`,
    ...topic.entries.map((e) =>
      [
        `## ${e.key} «${e.title}»`,
        ...(JSON.parse(e.rule) as string[]),
        ...sheetLines({
          view: e.viewJson ? (JSON.parse(e.viewJson) as RuleView) : undefined,
          table: e.tableJson ? (JSON.parse(e.tableJson) as DigestTable) : undefined,
        }),
        ...(JSON.parse(e.examples) as DigestExample[]).map(
          (x) => `- ${x.target} — ${x.translation}`,
        ),
        ...exceptionLines(e.exceptions ? (JSON.parse(e.exceptions) as string[]) : []),
        ...e.angles.map((a) => a.text),
      ].join("\n"),
    ),
  ].join("\n\n");

/**
 * The Digests of the lessons of a Profile by Material, and the examples of its Textbook and of
 * those lessons: each phrase with its Russian.
 */
async function readLessons(d: DrizzleD1Database, profileId: string) {
  const [entries, rows] = await d.batch([
    d
      .select({ examples: textbookEntry.examples })
      .from(textbookEntry)
      .innerJoin(textbookTopic, eq(textbookTopic.id, textbookEntry.topicId))
      .where(eq(textbookTopic.profileId, profileId)),
    d
      .select({ materialId: materialDigest.materialId, digest: materialDigest.digest })
      .from(materialDigest)
      .innerJoin(material, eq(material.id, materialDigest.materialId))
      .where(eq(material.profileId, profileId)),
  ]);
  const digests = new Map(rows.map((r) => [r.materialId, JSON.parse(r.digest) as Digest]));
  const examples = [
    ...entries.flatMap((e) => JSON.parse(e.examples) as DigestExample[]),
    ...[...digests.values()].flatMap((x) => x.blocks.flatMap((b) => b.examples)),
  ];
  return { digests, translations: new Map(examples.map((x) => [phrase(x.target), x.translation])) };
}

/**
 * Finds the Russian of the example of a word: the translation of the same phrase in the Textbook or
 * in a lesson. A phrase that stands there only inside a text has none.
 */
export async function exampleTranslations(
  d: DrizzleD1Database,
  profileId: string,
): Promise<(example: string) => string | undefined> {
  const { translations } = await readLessons(d, profileId);
  return (example) => translations.get(phrase(example));
}

/**
 * Moves the words of one old Topic into the Dictionary: one question to the Tutor, then one D1 batch
 * that writes the words and deletes the Topic. On an unfit answer it throws and deletes nothing.
 */
async function moveTopic(env: Env, topicId: string): Promise<void> {
  const d = drizzle(env.DB);
  const asked = await readOldTopic(d, topicId);
  if (!asked) return;
  // The cost of a model call belongs to a Material: here, to one that gave the Topic.
  const [materialId] = asked.entries.flatMap((e) => e.materialIds);
  if (!materialId) throw new Error(`The old Topic ${topicId} has no Material`);
  // The current Playbook: the Editions of old Materials have no such instruction.
  const instruction = embeddedPlaybook().file("content/tutor/vocabulary-move.md");
  const answer = await askStructured(
    env,
    materialId,
    "moveWords",
    movedWords,
    "слов Темы",
    fill(instruction, languageName(asked.language as LanguageCode)),
    oldTopicText(asked),
  );
  // A Material may have been deleted while the Tutor answered.
  const topic = await readOldTopic(d, topicId);
  if (!topic) return;
  const [topics, known] = await d.batch(dictionaryStatements(d, topic.profileId));
  const lessons = await readLessons(d, topic.profileId);
  const ofEntry = new Map(
    asked.entries.map((e) => [e.key, topic.entries.find((x) => x.id === e.id)?.materialIds ?? []]),
  );
  const ofTopic = [...new Set(topic.entries.flatMap((e) => e.materialIds))];
  const language = asked.language as LanguageCode;
  const moved = answer.words.map(({ entry, ...written }) => {
    // With an Entry id that the request did not have, any Material of the Topic keeps the word.
    const materialIds = ofEntry.get(entry) ?? ofTopic;
    const digests = materialIds.flatMap((id) => lessons.digests.get(id) ?? []);
    // Before `bareWord`: a wrong article must not cut the start of the word.
    const cleaned = cleanWord(written, language, digests);
    return { ...cleaned, word: bareWord(cleaned.word, cleaned.article), materialIds, digests };
  });
  if (
    moved.length === 0 ||
    moved.some((w) => !w.word || !w.translation.trim()) ||
    new Set(moved.map((w) => folded(w.word))).size < moved.length
  )
    throw new Error("The answer has no words, an empty word or translation, or a repeat");

  const added = moved.flatMap(({ example = "", ...word }) => {
    if (word.materialIds.length === 0) return [];
    const own = lessons.translations.has(phrase(example)) ? "" : example;
    // The old title, with no key: these words are still to be put into the fixed Topics.
    return [{ ...word, example: own, topic: { title: topic.title } }];
  });
  await d.batch([
    d.delete(textbookTopic).where(eq(textbookTopic.id, topicId)),
    ...addWordStatements(d, { topics, words: known }, added, {
      profileId: topic.profileId,
      language,
    }),
  ]);
}

/**
 * Moves every old word Topic, one durable step for each. A step is never retried: a later run takes
 * a failed Topic again, a few times after each start of the app.
 */
export async function convertOldVocabulary(
  env: Env,
  step: Pick<WorkflowStep, "do">,
): Promise<void> {
  const ids = await step.do("old word topics", () => oldTopics(env));
  for (const id of ids)
    await step.do(`words of ${id}`, { retries: { limit: 0, delay: 0 } }, async () => {
      tries.set(id, (tries.get(id) ?? 0) + 1);
      try {
        await moveTopic(env, id);
      } catch (error) {
        console.error("Could not move an old word Topic into the Dictionary", id, error);
      }
    });
}

// --- The words saved before the rules of their fields (ADR 0029) --------------------------------

/** The row of `setting` that says the saved words are clean. */
const CLEANED_KEY = "savedWordFieldsCleaned";
/** Words of one Profile that one durable step cleans. */
const CLEAN_BATCH = 20;

/** The statements that drop the help of a word written from a field it lost. */
type ForgetHelp = (
  d: DrizzleD1Database,
  wordId: string,
  lost: { article: boolean; example: string | null },
) => BatchItem<"sqlite">[];

const isCleaned = async (d: DrizzleD1Database) =>
  (await d.select().from(setting).where(eq(setting.key, CLEANED_KEY))).length > 0;

export async function hasUncleanedWords(env: Env): Promise<boolean> {
  const d = drizzle(env.DB);
  if (await isCleaned(d)) return false;
  return (await d.select({ id: dictionaryWord.id }).from(dictionaryWord).limit(1)).length > 0;
}

/** The ids of these words in batches of one Profile each. The words of a Profile come together. */
export function batchesByProfile(
  words: readonly { id: string; profileId: string }[],
  size: number,
): string[][] {
  const batches: { id: string; profileId: string }[][] = [];
  for (const word of words) {
    const last = batches.at(-1);
    if (last && last.length < size && last[0]!.profileId === word.profileId) last.push(word);
    else batches.push([word]);
  }
  return batches.map((batch) => batch.map((w) => w.id));
}

/** The ids of all words in batches of one Profile each. Null when the words are clean. */
async function wordsToClean(env: Env): Promise<string[][] | null> {
  const d = drizzle(env.DB);
  if (await isCleaned(d)) return null;
  const rows = await d
    .select({ id: dictionaryWord.id, profileId: dictionaryWord.profileId })
    .from(dictionaryWord)
    .orderBy(asc(dictionaryWord.profileId), asc(dictionaryWord.id));
  return batchesByProfile(rows, CLEAN_BATCH);
}

/**
 * Empties the wrong fields of these words, by the Digests of their Materials, in one D1 batch. A
 * field is emptied only while it has the value that was read. The row stays, so its training
 * progress stays too.
 */
async function cleanSavedBatch(env: Env, ids: string[], forgetHelp: ForgetHelp): Promise<void> {
  const d = drizzle(env.DB);
  const ofWords = inArray(dictionaryWordSource.wordId, ids);
  const materialIds = d
    .select({ id: dictionaryWordSource.materialId })
    .from(dictionaryWordSource)
    .where(ofWords);
  const [rows, sources, stored] = await d.batch([
    d
      .select({
        id: dictionaryWord.id,
        language: profile.language,
        word: dictionaryWord.word,
        translation: dictionaryWord.translation,
        article: dictionaryWord.article,
        preposition: dictionaryWord.preposition,
        example: dictionaryWord.example,
      })
      .from(dictionaryWord)
      .innerJoin(profile, eq(profile.id, dictionaryWord.profileId))
      .where(inArray(dictionaryWord.id, ids)),
    d.select().from(dictionaryWordSource).where(ofWords),
    d
      .select({ materialId: materialDigest.materialId, digest: materialDigest.digest })
      .from(materialDigest)
      .where(inArray(materialDigest.materialId, materialIds)),
  ]);
  const digests = new Map(stored.map((r) => [r.materialId, JSON.parse(r.digest) as Digest]));

  const statements = rows.flatMap(({ id, language, ...row }) => {
    const cleaned = cleanWord(
      {
        word: row.word,
        translation: row.translation,
        article: row.article ?? undefined,
        preposition: row.preposition ?? undefined,
        example: row.example ?? undefined,
      },
      language as LanguageCode,
      sources.filter((s) => s.wordId === id).flatMap((s) => digests.get(s.materialId) ?? []),
    );
    const lost = (["article", "preposition", "example"] as const).filter(
      (field) => row[field] !== null && cleaned[field] === undefined,
    );
    return [
      ...lost.map((field) =>
        d
          .update(dictionaryWord)
          .set({ [field]: null })
          .where(and(eq(dictionaryWord.id, id), eq(dictionaryWord[field], row[field]!))),
      ),
      ...forgetHelp(d, id, {
        article: lost.includes("article"),
        example: lost.includes("example") ? row.example : null,
      }),
    ];
  });
  const [first, ...rest] = statements;
  if (first) await d.batch([first, ...rest]);
}

/**
 * Removes the wrong article, preposition and example of every saved word, one durable step for each
 * batch, with no model call. A failed batch does not stop the others. The job is marked done only
 * when every batch passed, so after a failure a later run does it again.
 */
export async function cleanSavedWords(
  env: Env,
  step: Pick<WorkflowStep, "do">,
  forgetHelp: ForgetHelp,
): Promise<void> {
  const batches = await step.do("saved words to clean", () => wordsToClean(env));
  if (!batches) return;
  let failed = false;
  for (const ids of batches)
    try {
      await step.do(`fields of saved words ${ids[0]}`, () => cleanSavedBatch(env, ids, forgetHelp));
    } catch (error) {
      console.error("Could not clean the fields of saved words", ids, error);
      failed = true;
    }
  if (failed) return;
  await step.do("saved words are clean", async () => {
    await drizzle(env.DB)
      .insert(setting)
      .values({ key: CLEANED_KEY, value: "true" })
      .onConflictDoNothing();
  });
}
