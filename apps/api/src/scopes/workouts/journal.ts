// What the cabinet of the Tutor reads about the work of the learners of a class, and what goes after
// 60 days or with a learner (ADR 0082). Only work in the class notebook of a current member counts.
import { and, desc, eq, gte, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
import {
  classMember,
  dictionaryWord,
  homework,
  material,
  mistake,
  profile,
  textbookEntry,
  workout,
  workoutAnswer,
} from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import type { Results } from "./homework.ts";
import { startOfDay } from "./progress.ts";
import { headword } from "./tasks.ts";

const DAY = 86_400_000;
/** How long the app keeps a mistake. */
const KEPT_MS = 60 * DAY;
/** The days of practice are counted over this many days, today included. */
const PRACTICE_DAYS = 7;
/** The homework rows that one look cleans; the next look takes the rest. */
const HOMEWORK_PER_LOOK = 100;

/**
 * For each current member of a class: whether the homework of each of these class lessons is done,
 * and on how many of the last 7 days (in UTC) the member answered in «Тренажёр» or checked
 * «Домашка».
 */
export async function classPractice(
  env: Env,
  classroomId: string,
  originIds: readonly string[],
): Promise<{ memberId: string; homework: boolean[]; days: number }[]> {
  const d = drizzle(env.DB);
  const since = startOfDay(Date.now()) - (PRACTICE_DAYS - 1) * DAY;
  const notebook = eq(profile.classroomId, classroomId);
  const [members, done, answered, checked] = await d.batch([
    d
      .select({ id: classMember.id, userId: classMember.userId })
      .from(classMember)
      .where(and(eq(classMember.classroomId, classroomId), isNull(classMember.removedAt))),
    d
      .select({ userId: profile.userId, originId: material.originId })
      .from(homework)
      .innerJoin(material, eq(material.id, homework.materialId))
      .innerJoin(profile, eq(profile.id, material.profileId))
      .where(and(notebook, inArray(material.originId, [...originIds]), isNotNull(homework.doneAt))),
    d
      .selectDistinct({
        userId: profile.userId,
        day: sql<number>`${workoutAnswer.createdAt} / ${sql.raw(String(DAY))}`,
      })
      .from(workoutAnswer)
      .innerJoin(workout, eq(workout.id, workoutAnswer.workoutId))
      .innerJoin(profile, eq(profile.id, workout.profileId))
      .where(and(notebook, gte(workoutAnswer.createdAt, new Date(since)))),
    d
      .select({
        userId: profile.userId,
        times: sql<string | null>`json_extract(${homework.results}, '$.days')`,
      })
      .from(homework)
      .innerJoin(material, eq(material.id, homework.materialId))
      .innerJoin(profile, eq(profile.id, material.profileId))
      .where(notebook),
  ]);
  const days = [
    ...answered,
    ...checked.flatMap(({ userId, times }) =>
      (JSON.parse(times ?? "[]") as number[])
        .filter((time) => time >= since)
        .map((time) => ({ userId, day: startOfDay(time) / DAY })),
    ),
  ];
  return members.map(({ id, userId }) => ({
    memberId: id,
    homework: originIds.map((originId) =>
      done.some((h) => h.userId === userId && h.originId === originId),
    ),
    days: new Set(days.filter((a) => a.userId === userId).map((a) => a.day)).size,
  }));
}

/**
 * The mistakes of the current members of a class of the last 60 days, the newest first. A rule or a
 * word has the id of the one of the class that it is a copy of, so the learners share it.
 */
export async function classMistakes(env: Env, classroomId: string) {
  const rows = await drizzle(env.DB)
    .select({
      memberId: mistake.memberId,
      rule: textbookEntry,
      word: dictionaryWord,
      wrong: mistake.wrong,
      right: mistake.right,
      createdAt: mistake.createdAt,
    })
    .from(mistake)
    .innerJoin(classMember, eq(classMember.id, mistake.memberId))
    .leftJoin(textbookEntry, eq(textbookEntry.id, mistake.ruleId))
    .leftJoin(dictionaryWord, eq(dictionaryWord.id, mistake.wordId))
    .where(
      and(
        eq(classMember.classroomId, classroomId),
        isNull(classMember.removedAt),
        gte(mistake.createdAt, new Date(Date.now() - KEPT_MS)),
      ),
    )
    .orderBy(desc(mistake.createdAt));
  return rows.map(({ rule, word, ...kept }) => ({
    ...kept,
    ...(rule && {
      rule: { id: rule.originId ?? rule.id, name: rule.mistakeName ?? rule.title },
    }),
    ...(word && {
      word: { id: word.originId ?? word.id, text: headword(word.word, word.article) },
    }),
  }));
}

/**
 * Takes the wrong forms out of the checked parts that `goes` picks by the time of their check: the
 * gap answers and the words of «Написать» before their correction. All else of the homework stays.
 */
async function stripWrongForms(
  d: DrizzleD1Database,
  rows: readonly { materialId: string; results: string }[],
  goes: (at: number | undefined) => boolean,
) {
  const [first, ...rest] = rows.flatMap(({ materialId, results }) => {
    const { gaps, write, ...kept } = JSON.parse(results) as Results;
    const cleaned: Results = { ...kept, ...(gaps && { gaps }), ...(write && { write }) };
    if (gaps && goes(gaps.at)) {
      const { at: _, ...part } = gaps;
      cleaned.gaps = { ...part, gaps: gaps.gaps.map(({ wrong: _wrong, ...gap }) => gap) };
    }
    if (write && goes(write.at)) {
      const { at: _, ...part } = write;
      cleaned.write = { ...part, parts: write.parts.map(({ was: _was, ...place }) => place) };
    }
    return [
      d
        .update(homework)
        .set({ results: JSON.stringify(cleaned) })
        // A check that ran meanwhile stays; the next look reads it again.
        .where(and(eq(homework.materialId, materialId), eq(homework.results, results))),
    ];
  });
  if (first) await d.batch([first, ...rest]);
}

/**
 * Deletes the mistakes that are older than 60 days, and the wrong forms of that age in the homework
 * of class learners. A background look calls this.
 */
export async function deleteOldMistakes(env: Env): Promise<void> {
  const d = drizzle(env.DB);
  const before = Date.now() - KEPT_MS;
  await d.delete(mistake).where(lt(mistake.createdAt, new Date(before)));
  const rows = await d
    .select({ materialId: homework.materialId, results: homework.results })
    .from(homework)
    .innerJoin(material, eq(material.id, homework.materialId))
    .innerJoin(profile, eq(profile.id, material.profileId))
    .innerJoin(
      classMember,
      and(eq(classMember.classroomId, profile.classroomId), eq(classMember.userId, profile.userId)),
    )
    // A part with no wrong forms left has no time of its check.
    .where(
      sql`json_extract(${homework.results}, '$.gaps.at') < ${before}
        or json_extract(${homework.results}, '$.write.at') < ${before}`,
    )
    .limit(HOMEWORK_PER_LOOK);
  await stripWrongForms(d, rows, (at) => at !== undefined && at < before);
}

/**
 * Deletes what the app keeps of the mistakes of a removed member: the mistakes, and the wrong forms
 * in the homework of the notebook they had in the class, `profileId`. All other work stays. The
 * removal of a learner calls this.
 */
export async function forgetMemberMistakes(
  env: Env,
  memberId: string,
  profileId: string | undefined,
): Promise<void> {
  const d = drizzle(env.DB);
  await d.delete(mistake).where(eq(mistake.memberId, memberId));
  if (!profileId) return;
  const rows = await d
    .select({ materialId: homework.materialId, results: homework.results })
    .from(homework)
    .innerJoin(material, eq(material.id, homework.materialId))
    .where(eq(material.profileId, profileId));
  await stripWrongForms(d, rows, () => true);
}
