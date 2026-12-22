// The Dictionary of a Profile: Topics → words, one record for a word. Reading it for the Learner,
// and what a Textbook edit does with it: the Code Checks of its words, their text for the models and
// the statements that add them and forget a deleted Material. Which Materials gave a word is not
// shown to the Learner.
import { and, asc, eq, notExists } from "drizzle-orm";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
import type {
  Dictionary,
  Digest,
  TextbookDictionaryWord,
  TextbookEdit,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { dictionaryTopic, dictionaryWord, dictionaryWordSource, profile } from "../../db/schema.ts";
import { digestText } from "../digest/index.ts";
import type { Env } from "../../shared/env.ts";
import { words } from "../../shared/structured.ts";

/**
 * The words of an edit. An edit from before the Dictionary (stored, or the result of a Workflow
 * step that ran then) has no list.
 */
export const dictionaryWordsOf = (edit: TextbookEdit): TextbookDictionaryWord[] =>
  edit.dictionaryWords ?? [];

// --- One spelling of words, Topic titles and translations ---------------------------------------

const spaced = (s: string) => s.normalize("NFC").trim().replace(/\s+/g, " ");

/** Lower case with one apostrophe, to compare spellings; the length stays. */
const folded = (s: string) => s.toLowerCase().replaceAll("’", "'");

/** The word without the article written before it: «la mesa» with the article «la» is «mesa». */
function bareWord(word: string, article = ""): string {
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

/**
 * The Learner's Dictionary: Topics in the order they were made, their words in alphabetical order.
 * Which Materials gave a word is not part of it. Null when the Profile is not this Learner's.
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
    topics: topics
      .map((t) => ({
        id: t.id,
        title: t.title,
        words: rows
          .filter((w) => w.topicId === t.id)
          .sort((a, b) => alphabet.compare(a.wordKey, b.wordKey))
          .map((w) => ({
            id: w.id,
            word: w.word,
            translation: w.translation,
            ...(w.article ? { article: w.article } : {}),
            ...(w.preposition ? { preposition: w.preposition } : {}),
            ...(w.example ? { example: w.example } : {}),
          })),
      }))
      .filter((t) => t.words.length > 0),
  };
}

// --- The words of a Textbook edit ---------------------------------------------------------------

/** The words of a text in a row, to find a phrase in it word for word. */
const phrase = (s: string) => ` ${words(s.normalize("NFC")).join(" ").toLowerCase()} `;

/** Code Check violations of the words of an edit in Russian; empty when they pass. */
export function wordViolations(edit: TextbookEdit, digest: Digest): string[] {
  const v: string[] = [];
  // Stars mark the changing part of a table cell, inside a word.
  const lines = digestText(digest).replaceAll("*", "").split("\n").map(phrase);
  const seen = new Set<string>();
  for (const item of dictionaryWordsOf(edit)) {
    const word = bareWord(item.word, item.article);
    const name = `«${word}»`;
    if (!word) v.push("В словах для Словаря есть пустое слово: впишите его или уберите запись.");
    if (!item.translation.trim()) v.push(`У слова ${name} нет перевода.`);
    if (!item.topic.trim()) v.push(`У слова ${name} не названа тема.`);
    if (word && seen.has(folded(word)))
      v.push(`Слово ${name} названо для Словаря дважды: оставьте одну запись.`);
    seen.add(folded(word));
    const example = phrase(item.example ?? "");
    if (example.trim() && !lines.some((line) => line.includes(example)))
      v.push(
        `Пример слова ${name} не стоит дословно в Конспекте: «${item.example}». Возьмите фразу из Конспекта или уберите пример.`,
      );
  }
  return v;
}

/** The Dictionary words of an edit as text lines for the Methodologist. */
export function wordLines(edit: TextbookEdit): string[] {
  const added = dictionaryWordsOf(edit);
  if (!added.length) return [];
  return [
    "",
    "## Слова для Словаря",
    ...added.map((w) =>
      [
        `- Тема «${w.topic}»: ${w.word} — ${w.translation}`,
        w.article ? `артикль: ${w.article}` : "",
        w.preposition ? `предлог: ${w.preposition}` : "",
        w.example ? `пример: ${w.example}` : "",
      ]
        .filter(Boolean)
        .join("; "),
    ),
  ];
}

/**
 * The statements that put the words of an edit into the Dictionary, for the batch of the edit. A
 * known word keeps its Topic and gets what it lacks: a new translation, the article, the
 * preposition, the example. A Topic is made when a new word needs it.
 */
export function addWordStatements(
  d: DrizzleD1Database,
  rows: DictionaryRows,
  edit: TextbookEdit,
  ctx: { profileId: string; materialId: string },
) {
  const topicIds = new Map(rows.topics.map((t) => [titleKey(t.title), t.id]));
  let position = Math.max(-1, ...rows.topics.map((t) => t.position)) + 1;
  const known = new Map(rows.words.map((w) => [folded(w.wordKey), w]));

  const statements = [];
  for (const item of dictionaryWordsOf(edit)) {
    const word = bareWord(item.word, item.article);
    const key = folded(word);
    const old = known.get(key);
    let topicId = old?.topicId ?? topicIds.get(titleKey(item.topic));
    if (!topicId) {
      topicId = crypto.randomUUID();
      topicIds.set(titleKey(item.topic), topicId);
      statements.push(
        d.insert(dictionaryTopic).values({
          id: topicId,
          profileId: ctx.profileId,
          title: spaced(item.topic),
          position: position++,
        }),
      );
    }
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
      profileId: ctx.profileId,
      topicId,
      word: old?.word ?? word,
      wordKey: key,
      ...filled,
    };
    known.set(key, row);
    statements.push(
      d
        .insert(dictionaryWord)
        .values(row)
        .onConflictDoUpdate({
          target: [dictionaryWord.profileId, dictionaryWord.wordKey],
          set: filled,
        }),
      d
        .insert(dictionaryWordSource)
        .values({ wordId: row.id, materialId: ctx.materialId })
        .onConflictDoNothing(),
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
