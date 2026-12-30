// The lessons of a class are closed for a person who was removed from it: only free help stays on
// them, and no model is called for them. This is the one place of that rule, so that a later
// subscription can open them here (ADR 0081).
import { and, eq, exists, inArray, isNotNull, isNull, not, notExists, or } from "drizzle-orm";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
import {
  dictionaryWord,
  dictionaryWordSource,
  material,
  profile,
  textbookAngle,
  textbookEntrySource,
} from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";

/** A closed lesson, for a query that joins a lesson and its Profile. */
const closedLesson = and(isNull(profile.classroomId), isNotNull(material.originId))!;

/**
 * The ids of the open lessons of all Profiles, as a subquery: a job over all notebooks takes only
 * what one of these gives, so it calls no model for a closed lesson.
 */
export const openLessonIds = (d: DrizzleD1Database) =>
  d
    .select({ id: material.id })
    .from(material)
    .innerJoin(profile, eq(profile.id, material.profileId))
    .where(not(closedLesson));

/** For a query over `dictionaryWord`: a word that an open lesson gives, or that no lesson gives. */
export function openWord(d: DrizzleD1Database) {
  const sources = (open?: boolean) =>
    d
      .select({ id: dictionaryWordSource.wordId })
      .from(dictionaryWordSource)
      .innerJoin(material, eq(material.id, dictionaryWordSource.materialId))
      .innerJoin(profile, eq(profile.id, material.profileId))
      .where(
        and(
          eq(dictionaryWordSource.wordId, dictionaryWord.id),
          open ? not(closedLesson) : undefined,
        ),
      );
  return or(notExists(sources()), exists(sources(true)))!;
}

/** The ids of the closed lessons of a Profile. */
export async function closedLessonIds(
  d: DrizzleD1Database,
  profileId: string,
): Promise<ReadonlySet<string>> {
  const rows = await d
    .select({ id: material.id })
    .from(material)
    .innerJoin(profile, eq(profile.id, material.profileId))
    .where(and(eq(profile.id, profileId), closedLesson));
  return new Set(rows.map((r) => r.id));
}

/**
 * Whether the lessons that give one thing, a lesson, a rule or a word, close it: each of them is
 * closed. So what an own lesson also gives stays open, and so does what no lesson gives.
 */
export const allClosed = (closed: ReadonlySet<string>, materialIds: readonly string[]) =>
  materialIds.length > 0 && materialIds.every((id) => closed.has(id));

/**
 * Tells of the lessons of a Profile that give one thing whether they close it: each of them is a
 * copy of a class lesson, in a notebook that left its class (`allClosed`).
 */
export async function classLessonsClosed(
  env: Env,
  profileId: string,
): Promise<(materialIds: readonly string[]) => boolean> {
  const closed = await closedLessonIds(drizzle(env.DB), profileId);
  return (materialIds) => allClosed(closed, materialIds);
}

/** Whether only closed lessons give one of these words of a Profile, or this rule. */
export async function asksClosedLesson(
  d: DrizzleD1Database,
  profileId: string,
  wordIds: readonly string[],
  entryId = "",
): Promise<boolean> {
  const closed = await closedLessonIds(d, profileId);
  if (closed.size === 0) return false;
  const [words, rules, angles] = await d.batch([
    d
      .select({ of: dictionaryWordSource.wordId, materialId: dictionaryWordSource.materialId })
      .from(dictionaryWordSource)
      .where(inArray(dictionaryWordSource.wordId, [...wordIds])),
    d
      .select({ of: textbookEntrySource.entryId, materialId: textbookEntrySource.materialId })
      .from(textbookEntrySource)
      .where(eq(textbookEntrySource.entryId, entryId)),
    d
      .select({ of: textbookAngle.entryId, materialId: textbookAngle.materialId })
      .from(textbookAngle)
      .where(eq(textbookAngle.entryId, entryId)),
  ]);
  const sources = new Map<string, string[]>();
  for (const { of, materialId } of [...words, ...rules, ...angles])
    sources.set(of, [...(sources.get(of) ?? []), materialId]);
  return [...sources.values()].some((ids) => allClosed(closed, ids));
}
