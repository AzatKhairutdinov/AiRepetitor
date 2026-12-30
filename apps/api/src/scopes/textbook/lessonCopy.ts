// The copy of a class lesson in the notebook of a member: its rules of «Учебник» and its words of
// «Словарь», each linked to its source by `originId` (ADR 0081). One write makes the copy, and the
// same one takes a later correction of the source in place, so the progress of the member stays.
// No model is called. The copy of the lesson itself and of its «Конспект» is made by the caller.
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
import {
  dictionaryWord,
  dictionaryWordSource,
  material,
  profile,
  textbookAngle,
  textbookEntry,
  textbookEntrySource,
  textbookLink,
  textbookTopic,
} from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import {
  type ForgetHelp,
  dictionaryStatements,
  redoWordStatements,
  topicIdsOf,
} from "./dictionary.ts";
import { listed } from "./readyTables.ts";
import { forgetMaterialStatements } from "./textbook.ts";

/** The rows of the «Учебник» and «Словарь» of a notebook, as they are stored. */
async function notebookRows(d: DrizzleD1Database, profileId: string) {
  const topicIds = d
    .select({ id: textbookTopic.id })
    .from(textbookTopic)
    .where(eq(textbookTopic.profileId, profileId));
  const entryIds = d
    .select({ id: textbookEntry.id })
    .from(textbookEntry)
    .where(inArray(textbookEntry.topicId, topicIds));
  const [topics, entries, angles, links, sources, wordTopics, words, wordSources] = await d.batch([
    d.select().from(textbookTopic).where(eq(textbookTopic.profileId, profileId)),
    d.select().from(textbookEntry).where(inArray(textbookEntry.topicId, topicIds)),
    d.select().from(textbookAngle).where(inArray(textbookAngle.entryId, entryIds)),
    d.select().from(textbookLink).where(inArray(textbookLink.entryId, entryIds)),
    d.select().from(textbookEntrySource).where(inArray(textbookEntrySource.entryId, entryIds)),
    ...dictionaryStatements(d, profileId),
    d
      .select({
        wordId: dictionaryWordSource.wordId,
        materialId: dictionaryWordSource.materialId,
      })
      .from(dictionaryWordSource)
      .innerJoin(dictionaryWord, eq(dictionaryWord.id, dictionaryWordSource.wordId))
      .where(eq(dictionaryWord.profileId, profileId)),
  ]);
  return { topics, entries, angles, links, sources, wordTopics, words, wordSources };
}

type NotebookRows = Awaited<ReturnType<typeof notebookRows>>;

/** The class lesson, its copy, and the notebook of the copy. */
interface Copy {
  originId: string;
  copyId: string;
  profileId: string;
}

const byOrigin = <T extends { originId: string | null }>(rows: readonly T[]) =>
  new Map(rows.flatMap((r) => (r.originId ? [[r.originId, r] as const] : [])));

/**
 * The writes of the rules. The copy takes the rules that the lesson gives now, and it reads again
 * those it gave before, since the source of such a rule may hold other lessons too.
 */
function ruleStatements(
  d: DrizzleD1Database,
  source: NotebookRows,
  own: NotebookRows,
  { originId, copyId, profileId }: Copy,
) {
  const givenBy = (rows: NotebookRows, materialId: string) =>
    new Set(
      [...rows.sources, ...rows.angles]
        .filter((r) => r.materialId === materialId)
        .map((r) => r.entryId),
    );
  const now = givenBy(source, originId);
  const before = givenBy(own, copyId);
  const had = new Set(own.entries.filter((e) => before.has(e.id)).map((e) => e.originId));
  const copied = source.entries.filter((e) => now.has(e.id) || had.has(e.id));

  const statements: BatchItem<"sqlite">[] = [];
  const ownTopics = byOrigin(own.topics);
  const topicIds = new Map<string, string>();
  const used = new Set(copied.map((e) => e.topicId));
  for (const { id: from, section, title, position } of source.topics) {
    if (!used.has(from)) continue;
    const old = ownTopics.get(from);
    const id = old?.id ?? crypto.randomUUID();
    topicIds.set(from, id);
    const row = { section, title, position };
    statements.push(
      old
        ? d.update(textbookTopic).set(row).where(eq(textbookTopic.id, id))
        : d.insert(textbookTopic).values({ id, profileId, originId: from, ...row }),
    );
  }

  const ownEntries = byOrigin(own.entries);
  // Source id → id of the copy, for all copies of the notebook.
  const entryIds = new Map([...ownEntries].map(([from, e]) => [from, e.id]));
  for (const { id: from, topicId, tenses, originId: _, ...content } of copied) {
    const old = ownEntries.get(from);
    const id = old?.id ?? crypto.randomUUID();
    entryIds.set(from, id);
    // The tenses are read from the explanation, so they stay while it does.
    const same =
      old &&
      (["rule", "viewJson", "tableJson", "exceptions"] as const).every(
        (key) => old[key] === content[key],
      );
    const row = {
      ...content,
      topicId: topicIds.get(topicId)!,
      tenses: tenses ?? (same ? old.tenses : null),
    };
    statements.push(
      old
        ? d.update(textbookEntry).set(row).where(eq(textbookEntry.id, id))
        : d.insert(textbookEntry).values({ id, originId: from, ...row }),
    );
  }

  statements.push(
    d.delete(textbookEntrySource).where(eq(textbookEntrySource.materialId, copyId)),
    d.delete(textbookAngle).where(eq(textbookAngle.materialId, copyId)),
  );
  for (const s of source.sources.filter((s) => s.materialId === originId))
    statements.push(
      d
        .insert(textbookEntrySource)
        .values({ entryId: entryIds.get(s.entryId)!, materialId: copyId }),
    );
  for (const a of source.angles.filter((a) => a.materialId === originId))
    statements.push(
      d
        .insert(textbookAngle)
        .values({ ...a, entryId: entryIds.get(a.entryId)!, materialId: copyId }),
    );

  // «См. также» of the copied rules, as the source has it now.
  const from = new Set(copied.map((e) => e.id));
  const ids = copied.map((e) => entryIds.get(e.id)!);
  statements.push(d.delete(textbookLink).where(inArray(textbookLink.entryId, listed(ids))));
  for (const link of source.links) {
    if (!from.has(link.entryId) && !from.has(link.seeAlsoId)) continue;
    const entryId = entryIds.get(link.entryId);
    const seeAlsoId = entryIds.get(link.seeAlsoId);
    if (entryId && seeAlsoId)
      statements.push(d.insert(textbookLink).values({ entryId, seeAlsoId }).onConflictDoNothing());
  }
  return statements;
}

/**
 * The writes of the words. A word of the notebook with the same spelling is the copy of a word,
 * then the one linked to its source. A word that the lesson no longer gives leaves it as in a lesson
 * made again (`redoWordStatements`).
 */
async function wordStatements(
  d: DrizzleD1Database,
  source: NotebookRows,
  own: NotebookRows,
  { originId, copyId, profileId }: Copy,
  forgetHelp: ForgetHelp,
) {
  const givenBy = (rows: NotebookRows, materialId: string) =>
    new Set(rows.wordSources.filter((s) => s.materialId === materialId).map((s) => s.wordId));
  const now = givenBy(source, originId);
  const before = givenBy(own, copyId);
  const had = new Set(own.words.filter((w) => before.has(w.id)).map((w) => w.originId));
  const copied = source.words.filter((w) => now.has(w.id) || had.has(w.id));

  // All spellings first: a word with a new spelling then never takes that of another word.
  const spelled = new Map(own.words.map((w) => [w.wordKey, w]));
  const linked = byOrigin(own.words);
  const matches = new Map(
    copied.flatMap((w) => {
      const match = spelled.get(w.wordKey);
      return match ? [[w.id, match] as const] : [];
    }),
  );
  const taken = new Set([...matches.values()].map((w) => w.id));
  for (const w of copied) {
    const match = linked.get(w.id);
    if (!matches.has(w.id) && match && !taken.has(match.id)) matches.set(w.id, match);
  }

  const topics: BatchItem<"sqlite">[] = [];
  const { idOf } = topicIdsOf(d, own.wordTopics, profileId, topics);
  const ownTopics = byOrigin(own.wordTopics);
  const topicOf = (from: string) => {
    const { key, title } = source.wordTopics.find((t) => t.id === from)!;
    return ownTopics.get(from)?.id ?? idOf({ key, title, originId: from });
  };

  const writes: BatchItem<"sqlite">[] = [];
  const marks: BatchItem<"sqlite">[] = [];
  for (const word of copied) {
    const old = matches.get(word.id);
    const id = old?.id ?? crypto.randomUUID();
    // What the member did with the word, «Знаю» and a move to a Topic, stays theirs.
    const row = {
      word: word.word,
      wordKey: word.wordKey,
      translation: word.translation,
      article: word.article,
      preposition: word.preposition,
      example: word.example,
      form: word.form,
      extra: word.extra,
      partOfSpeech: word.partOfSpeech,
      originId: word.id,
    };
    if (old) {
      // The help written from a field that changes goes; a new spelling changes all of them.
      const renamed = old.wordKey !== word.wordKey;
      writes.push(
        ...forgetHelp(d, id, {
          article: renamed || old.article !== word.article,
          example: !renamed && old.example === word.example ? null : old.example,
        }),
        d
          .update(dictionaryWord)
          .set({ ...row, ...(old.topicBeforeMove === null && { topicId: topicOf(word.topicId) }) })
          .where(eq(dictionaryWord.id, id)),
      );
    } else
      writes.push(
        d.insert(dictionaryWord).values({ id, profileId, topicId: topicOf(word.topicId), ...row }),
      );
    if (now.has(word.id))
      marks.push(
        d
          .insert(dictionaryWordSource)
          .values({ wordId: id, materialId: copyId })
          .onConflictDoNothing(),
      );
  }
  const dropped = await redoWordStatements(
    d,
    { topics: own.wordTopics, words: own.words },
    {
      materialId: copyId,
      words: source.words.filter((w) => now.has(w.id)).map((w) => ({ word: w.wordKey })),
      used: [],
      // Done above, for each word that changes.
      forgetHelp: () => [],
    },
  );
  // A new Topic first, since its words point to it; the new spellings before the words that go.
  return [...topics, ...writes, ...dropped.statements, ...marks];
}

/**
 * Makes the copy of a class lesson hold the rules and words of its source, in one D1 batch: the
 * first time, and after each correction. Nothing changes when the lesson is no copy, its source is
 * gone, or its notebook left the class. `forgetHelp` drops the help written from a word field that
 * changes. One lesson of a notebook at a time.
 */
export async function copyLessonContent(
  env: Env,
  copyId: string,
  forgetHelp: ForgetHelp,
): Promise<void> {
  const d = drizzle(env.DB);
  const [copy] = await d
    .select({ originId: material.originId, profileId: material.profileId })
    .from(material)
    .innerJoin(profile, eq(profile.id, material.profileId))
    .where(and(eq(material.id, copyId), isNotNull(profile.classroomId)));
  if (!copy?.originId) return;
  const [origin] = await d
    .select({ profileId: material.profileId })
    .from(material)
    .where(eq(material.id, copy.originId));
  if (!origin) return;
  const source = await notebookRows(d, origin.profileId);
  const own = await notebookRows(d, copy.profileId);
  const link = { originId: copy.originId, copyId, profileId: copy.profileId };
  const [first, ...rest] = ruleStatements(d, source, own, link);
  await d.batch([
    first!,
    ...rest,
    ...(await wordStatements(d, source, own, link, forgetHelp)),
    // After the writes: what no lesson of the notebook gives any more goes.
    ...forgetMaterialStatements(d, copy.profileId),
  ]);
}

/** Takes a correction of a class lesson to each copy of it (`copyLessonContent`). */
export async function updateLessonCopies(
  env: Env,
  originId: string,
  forgetHelp: ForgetHelp,
): Promise<void> {
  const copies = await drizzle(env.DB)
    .select({ id: material.id })
    .from(material)
    .where(eq(material.originId, originId));
  for (const { id } of copies) await copyLessonContent(env, id, forgetHelp);
}
