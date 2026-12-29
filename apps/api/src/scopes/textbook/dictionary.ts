// The Dictionary of a Profile: Topics → words, one record for a word. Reading it for the Learner,
// and the statements that add the words of a lesson (lessonWords.ts), replace them when the lesson is
// made again and forget a deleted Material. Which Materials gave a word is not shown to the Learner.
// It also has two jobs done once on stored data: they move the old word Topics of the Textbook into
// the Dictionary, and remove the wrong fields of words saved before the rules.
// A third one, the sort of the words in old Topics, is in `sortWords.ts`.
import type { WorkflowStep } from "cloudflare:workers";
import type { LessonWord } from "@airepetitor/flows";
import { cyrillicToLatin } from "@airepetitor/formats/serbian";
import { and, asc, eq, exists, inArray, isNull, ne, notExists, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
import { alias } from "drizzle-orm/sqlite-core";
import { z } from "zod";
import type {
  Dictionary,
  Digest,
  DigestExample,
  DigestTable,
  LanguageCode,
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
  wordProgress,
  workoutAnswer,
} from "../../db/schema.ts";
import {
  type StoredView,
  askStructured,
  exceptionLines,
  fill,
  lessonsWithMistakes,
  readDigest,
  readSheet,
  savedPairs,
  sheetLines,
} from "../digest/index.ts";
import { tutorModel } from "../../shared/models/roles.ts";
import { embeddedPlaybook } from "../playbook/index.ts";
import { languageName } from "../profiles/index.ts";
import type { Env } from "../../shared/env.ts";
import { structured, words } from "../../shared/structured.ts";
import { FIXED_TOPICS, TOPIC_GROUPS, UNSORTED_TOPIC } from "../../shared/topics.ts";
import { readyTables } from "./readyTables.ts";
import { verbLanguage } from "./verbLanguages.ts";
import { articlesOf, cleanWord, modelWordSchema } from "./wordFields.ts";

// --- The parts of an edit -----------------------------------------------------------------------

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

export const titleKey = (title: string) => folded(spaced(title)).replaceAll("ё", "е");

const variants = (translation: string) =>
  translation
    .split(/[;,]/)
    .map((v) => v.trim())
    .filter(Boolean);

/**
 * The known translations and after them the new ones, joined by «; »: for the words of the old
 * vocabulary of the Textbook, which may hold one word in two Topics.
 */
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
 * word can be moved to. A verb with a ready table has the mark of its forms and the forms of that
 * table, not an older saved one. Which Materials gave a word is not part of it. Null when the Profile
 * is not this Learner's.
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
  const verbs = rows.filter((w) => w.partOfSpeech === "verb").map((w) => w.wordKey);
  const tables = await readyTables(env, owned.language, verbs);
  const shownWord = (w: DictionaryRows["words"][number]) => {
    const ready =
      w.partOfSpeech === "verb" ? tables(w.wordKey, titleKey(w.translation)) : undefined;
    // The forms of a ready table, else the saved form.
    const forms = ready
      ? verbLanguage(owned.language)!.inDictionary(w.wordKey, ready.table)
      : w.form
        ? { form: w.form }
        : {};
    return {
      id: w.id,
      word: w.word,
      translation: w.translation,
      ...(w.article ? { article: w.article } : {}),
      ...(w.preposition ? { preposition: w.preposition } : {}),
      ...(w.example ? { example: w.example } : {}),
      ...(w.knownAt ? { known: true } : {}),
      ...forms,
      ...(ready ? { hasForms: true } : {}),
    };
  };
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
          .map(shownWord),
      }))
      .filter((t) => t.words.length > 0),
  };
}

// --- The words a lesson gives ---------------------------------------------------------------------

/** The keys under which words may be held: as written, and without the article before each. */
export function nameKeys(names: readonly string[], language: LanguageCode): Set<string> {
  const keys = new Set<string>();
  for (const name of names) {
    const written = spaced(name.replace(/[*_]|\([^)]*\)/g, ""));
    const text = language === "sr" ? cyrillicToLatin(written) : written;
    keys.add(folded(text));
    for (const article of articlesOf(language)) keys.add(folded(bareWord(text, article)));
  }
  return keys;
}

/** The keys of the «Слова» list of a «Конспект». */
export const listedKeys = (digest: Digest, language: LanguageCode) =>
  nameKeys(
    digest.words.map((w) => w.word),
    language,
  );

/** Whether `keys` hold a stored word, as written or with its preposition. */
export const holdsKey = (keys: ReadonlySet<string>, key: string, preposition?: string | null) =>
  keys.has(key) || (!!preposition && keys.has(`${key} ${folded(preposition)}`));

// --- The words of other lessons (ADR 0059) --------------------------------------------------------

/** The reads of what a lesson finds in the Dictionary, for one D1 batch: its upload, then links. */
export function linkStatements(d: DrizzleD1Database, materialId: string) {
  const profileOf = d
    .select({ id: material.profileId })
    .from(material)
    .where(eq(material.id, materialId));
  return [
    d.select({ uploadedAt: material.createdAt }).from(material).where(eq(material.id, materialId)),
    d
      .select({
        wordId: dictionaryWordSource.wordId,
        materialId: dictionaryWordSource.materialId,
        uploadedAt: material.createdAt,
      })
      .from(dictionaryWordSource)
      .innerJoin(material, eq(material.id, dictionaryWordSource.materialId))
      .where(inArray(material.profileId, profileOf)),
  ] as const;
}

/**
 * The words of the Dictionary that a lesson has from other lessons, and the ids of those that a
 * lesson uploaded before it gave. A lesson's own words are those it gave that no earlier lesson has;
 * it knows all other words.
 */
export function knownWordsOf(
  materialId: string,
  words: DictionaryRows["words"],
  [uploaded, links]: readonly [
    readonly { uploadedAt: Date }[],
    readonly { wordId: string; materialId: string; uploadedAt: Date }[],
  ],
) {
  const at = uploaded[0]?.uploadedAt;
  if (!at) throw new Error(`Material ${materialId} not found`);
  const given = new Set(links.filter((l) => l.materialId === materialId).map((l) => l.wordId));
  const earlier = new Set(links.filter((l) => l.uploadedAt < at).map((l) => l.wordId));
  // A word that the Learner added with «В словарь» is not the lesson's own: it stays as it is.
  const known = words.filter((w) => w.addedByLearner || !given.has(w.id) || earlier.has(w.id));
  return { known, earlier };
}

/** The Topic a new word goes into. */
interface TopicChoice {
  title: string;
  /** None for a Topic that keeps the title of an old word Topic of the Textbook. */
  key?: string | null;
  /** Of the copy of a class lesson: the Topic of the class notebook that a new one is made from. */
  originId?: string;
}

/** The fixed Topic a model named; «Разобрать» for no name or another one. */
export const chosenTopic = (name = ""): TopicChoice =>
  FIXED_TOPICS.find((t) => titleKey(t.title) === titleKey(name)) ?? UNSORTED_TOPIC;

/** What tells whether a stored Topic is the chosen one: its key, else its title. */
const slot = ({ key, title }: { key?: string | null; title: string }) =>
  key ?? `title:${titleKey(title)}`;

/** A word for the Dictionary, with its rules applied, and the Materials that give it. */
type SourcedWord = Omit<LessonWord, "topic"> & {
  topic: TopicChoice;
  materialIds: readonly string[];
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
          originId: topic.originId,
        }),
      );
    }
    return id;
  };
  return { ids, idOf };
}

/**
 * The statements that put words into the Dictionary, for one D1 batch with what brought them. A
 * stored word gets what it lacks: the article, the preposition, the example, the form. It keeps its
 * translation and its Topic; only a word in «Разобрать» can get a fixed one. With `join` it gets
 * the new translations too. A Topic is made when a word needs it. A word of `replaced`
 * (`redoWordStatements`) keeps none of its old fields.
 *
 * `listed` are the keys of the «Слова» list of the lesson's «Конспект» (`listedKeys`): a new word
 * that is not there is extra, and a word that is there is extra no longer (ADR 0033).
 * `addedByLearner` marks the new words as those of «В словарь».
 */
export function addWordStatements(
  d: DrizzleD1Database,
  rows: DictionaryRows,
  added: readonly SourcedWord[],
  {
    profileId,
    listed,
    replaced,
    join,
    addedByLearner = false,
  }: {
    profileId: string;
    listed?: ReadonlySet<string>;
    replaced?: ReadonlySet<string>;
    join?: boolean;
    addedByLearner?: boolean;
  },
) {
  const known = new Map(rows.words.map((w) => [folded(w.wordKey), w]));
  const isListed = (key: string, preposition?: string | null) =>
    !listed || holdsKey(listed, key, preposition);

  const statements: BatchItem<"sqlite">[] = [];
  const { ids: topicIds, idOf: topicId } = topicIdsOf(d, rows.topics, profileId, statements);
  // The lesson lists these: the Tutor of the word step need not have named them again.
  if (listed)
    for (const old of rows.words)
      if (old.extra && isListed(folded(old.wordKey), old.preposition))
        statements.push(
          d.update(dictionaryWord).set({ extra: false }).where(eq(dictionaryWord.id, old.id)),
        );
  for (const item of added) {
    const word = bareWord(item.word, item.article);
    const key = folded(word);
    const old = known.get(key);
    const sorted =
      !!old &&
      old.topicId === topicIds.get(UNSORTED_TOPIC.key) &&
      !!item.topic.key &&
      item.topic.key !== UNSORTED_TOPIC.key;
    // The record whose fields the new ones are added to.
    const base = old && !replaced?.has(old.id) ? old : undefined;
    const translation = item.translation.trim();
    const filled = {
      translation: !base
        ? translation
        : join
          ? joinTranslations(base.translation, translation)
          : base.translation,
      article: base?.article ?? (item.article?.trim() || null),
      preposition: base?.preposition ?? (item.preposition?.trim() || null),
      example: base?.example ?? (item.example?.trim() || null),
      partOfSpeech: base?.partOfSpeech ?? item.partOfSpeech ?? old?.partOfSpeech ?? null,
      // A known word keeps its form; one with none gets it.
      form: base?.form ? base.form : (item.form ?? base?.form ?? null),
      extra: (base?.extra ?? true) && !isListed(key, base?.preposition ?? item.preposition?.trim()),
    };
    const row = {
      id: old?.id ?? crypto.randomUUID(),
      profileId,
      topicId: old && !sorted ? old.topicId : topicId(item.topic),
      word: old?.word ?? word,
      wordKey: key,
      ...filled,
      // A later lesson keeps the mark «Знаю» and that of a move: a conflict writes only `filled`.
      knownAt: old?.knownAt ?? null,
      topicBeforeMove: old?.topicBeforeMove ?? null,
      addedByLearner: old?.addedByLearner ?? addedByLearner,
      originId: old?.originId ?? null,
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
 * What a lesson made again does to the words it gave before, for the batch of its edit, ahead of
 * the new words (ADR 0035). A word that only this lesson gave and gives again is `replaced`:
 * `addWordStatements` writes the new fields over its own, and `statements` drop the help written
 * from a field that changes. A word the new version lacks forgets this lesson if another one gave it
 * too. Else it goes, unless the Learner practised it, pressed «Уже знаю» or moved it by hand. The
 * words of other lessons that the new version uses (`used`) stay as they are, and so does a word
 * that the Learner added with «В словарь».
 */
export async function redoWordStatements(
  d: DrizzleD1Database,
  rows: DictionaryRows,
  {
    materialId,
    words,
    used,
    forgetHelp,
  }: {
    materialId: string;
    words: readonly Pick<LessonWord, "word" | "article" | "example">[];
    used: DictionaryRows["words"];
    forgetHelp: ForgetHelp;
  },
) {
  const fromLesson = d
    .select({ id: dictionaryWordSource.wordId })
    .from(dictionaryWordSource)
    .where(eq(dictionaryWordSource.materialId, materialId));
  const sources = await d
    .select()
    .from(dictionaryWordSource)
    .where(inArray(dictionaryWordSource.wordId, fromLesson));
  const own = new Set(sources.map((s) => s.wordId));
  for (const s of sources) if (s.materialId !== materialId) own.delete(s.wordId);
  const given = new Map(words.map((w) => [folded(bareWord(w.word, w.article)), w]));

  const statements: BatchItem<"sqlite">[] = [];
  const replaced = new Set<string>();
  for (const old of rows.words) {
    const item = own.has(old.id) ? given.get(folded(old.wordKey)) : undefined;
    if (!item) continue;
    replaced.add(old.id);
    statements.push(
      ...forgetHelp(d, old.id, {
        article: old.article !== (item.article?.trim() || null),
        example: old.example === (item.example?.trim() || null) ? null : old.example,
      }),
    );
  }

  // One parameter for all the keys: D1 allows about a hundred in a query.
  const keys = JSON.stringify([...given.keys(), ...used.map((w) => w.wordKey)]);
  const lacking = and(
    sql`${dictionaryWord.wordKey} not in (select value from json_each(${keys}))`,
    eq(dictionaryWord.addedByLearner, false),
  );
  const other = alias(dictionaryWordSource, "other_source");
  statements.push(
    d.delete(dictionaryWordSource).where(
      and(
        eq(dictionaryWordSource.materialId, materialId),
        inArray(
          dictionaryWordSource.wordId,
          d.select({ id: dictionaryWord.id }).from(dictionaryWord).where(lacking),
        ),
        exists(
          d
            .select({ x: other.wordId })
            .from(other)
            .where(
              and(eq(other.wordId, dictionaryWordSource.wordId), ne(other.materialId, materialId)),
            ),
        ),
      ),
    ),
    // A lacking word that still has this lesson has no other one.
    d
      .delete(dictionaryWord)
      .where(
        and(
          inArray(dictionaryWord.id, fromLesson),
          lacking,
          isNull(dictionaryWord.knownAt),
          isNull(dictionaryWord.topicBeforeMove),
          notExists(
            d
              .select({ x: wordProgress.wordId })
              .from(wordProgress)
              .where(eq(wordProgress.wordId, dictionaryWord.id)),
          ),
          notExists(
            d
              .select({ x: workoutAnswer.wordId })
              .from(workoutAnswer)
              .where(eq(workoutAnswer.wordId, dictionaryWord.id)),
          ),
        ),
      ),
  );
  return { statements, replaced };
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

/**
 * An old Topic, its Entries each with its sheet, as the reader gives it, and the Materials that gave
 * it. Null when the Topic is gone.
 */
async function readOldTopic(d: DrizzleD1Database, topicId: string) {
  const entryIds = d
    .select({ id: textbookEntry.id })
    .from(textbookEntry)
    .where(eq(textbookEntry.topicId, topicId));
  const profileOfTopic = d
    .select({ id: textbookTopic.profileId })
    .from(textbookTopic)
    .where(eq(textbookTopic.id, topicId));
  const [[topic], entries, angles, sources, lessons] = await d.batch([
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
    lessonsWithMistakes(d, profileOfTopic),
  ]);
  if (!topic) return null;
  const pairs = savedPairs(lessons);
  return {
    ...topic,
    entries: entries.map((e, i) => {
      const own = angles.filter((a) => a.entryId === e.id);
      const from = [...sources.filter((s) => s.entryId === e.id), ...own].map((r) => r.materialId);
      const sheet = readSheet(
        {
          rule: JSON.parse(e.rule) as string[],
          ...(e.viewJson ? { view: JSON.parse(e.viewJson) as StoredView } : {}),
          ...(e.tableJson ? { table: JSON.parse(e.tableJson) as DigestTable } : {}),
          examples: JSON.parse(e.examples) as DigestExample[],
          ...(e.exceptions ? { exceptions: JSON.parse(e.exceptions) as string[] } : {}),
          angles: own,
        },
        pairs,
      );
      const materialIds = [...new Set(from)];
      return { id: e.id, title: e.title, key: `E${i + 1}`, sheet, materialIds };
    }),
  };
}

/** An old Topic as the Tutor reads it. */
const oldTopicText = (topic: NonNullable<Awaited<ReturnType<typeof readOldTopic>>>) =>
  [
    `# Тема «${topic.title}»`,
    ...topic.entries.map(({ key, title, sheet }) =>
      [
        `## ${key} «${title}»`,
        ...sheet.rule,
        ...sheetLines(sheet),
        ...sheet.examples.map((x) => `- ${x.target} — ${x.translation}`),
        ...exceptionLines(sheet.exceptions),
        ...sheet.angles.map((a) => a.text),
      ].join("\n"),
    ),
  ].join("\n\n");

/** The words of a text in a row, to find a phrase in it word for word. */
const phrase = (s: string) => ` ${words(s.normalize("NFC")).join(" ").toLowerCase()} `;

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
  const digests = new Map(rows.map((r) => [r.materialId, readDigest(r.digest)]));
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
    tutorModel(env),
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
    return { ...cleaned, word: bareWord(cleaned.word, cleaned.article), materialIds };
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
      join: true,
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
export type ForgetHelp = (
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

/**
 * The ids of the words with no form in batches of one Profile each. Null when the words are clean.
 * A word with a form is from the word step, which checks its fields against the whole lesson (ADR
 * 0033), or the job of verbForms.ts has reached it, which runs after this one.
 */
async function wordsToClean(env: Env): Promise<string[][] | null> {
  const d = drizzle(env.DB);
  if (await isCleaned(d)) return null;
  const rows = await d
    .select({ id: dictionaryWord.id, profileId: dictionaryWord.profileId })
    .from(dictionaryWord)
    .where(isNull(dictionaryWord.form))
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
  const digests = new Map(stored.map((r) => [r.materialId, readDigest(r.digest)]));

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
