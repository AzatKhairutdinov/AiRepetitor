// The lessons of a class: «Уроки», «Выдать классу» and the correction of a lesson.
import { and, asc, eq, inArray, isNotNull, isNull, or } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type {
  ClassLesson,
  ClassLessonList,
  CorrectLessonRequest,
  GiveLessonRequest,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import {
  classMember,
  classroom,
  lessonGiven,
  material,
  materialDigest,
  profile,
  textbookEdit,
} from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import {
  CLASS_NOT_FOUND,
  LEARNER_NOT_FOUND,
  LESSON_ALREADY_GIVEN,
  LESSON_NOT_FOUND,
  LESSON_NOT_READY,
  NO_LEARNER_TICKED,
} from "../../shared/reasons.ts";
import { listMaterials } from "../intake/index.ts";
import { startClassMerge } from "../orchestration/index.ts";
import { openClassProfile } from "../profiles/index.ts";
import { deliverLesson } from "../textbook/index.ts";
import { forgetHelpStatements } from "../workouts/index.ts";
import { ownClass } from "./access.ts";
import { currentMembers } from "./classes.ts";
import { type TutorResult, done, refused } from "./result.ts";

/** The lessons in the Tutor's notebook of a class, the newest first. */
export async function lessonsOf(env: Env, tutorId: string, classId: string) {
  const notebook = await openClassProfile(env, tutorId, classId);
  const summaries = (await listMaterials(env, tutorId, notebook!.id)) ?? [];
  const given = await drizzle(env.DB)
    .select({ id: material.id, givenAt: material.givenAt })
    .from(material)
    .where(and(eq(material.profileId, notebook!.id), isNotNull(material.givenAt)));
  const givenAt = new Map(given.map((row) => [row.id, row.givenAt!.toISOString()]));
  return summaries.map((lesson): ClassLesson => ({
    ...lesson,
    ...(givenAt.has(lesson.id) && { givenAt: givenAt.get(lesson.id)! }),
  }));
}

export async function listLessons(
  env: Env,
  tutorId: string,
  classId: string,
): Promise<TutorResult<ClassLessonList>> {
  if (!(await ownClass(env, tutorId, classId))) return refused(404, CLASS_NOT_FOUND);
  return done({ items: await lessonsOf(env, tutorId, classId) });
}

/** A lesson in the Tutor's notebook of the class; null for any other Material. */
async function classLesson(env: Env, tutorId: string, classId: string, lessonId: string) {
  const [row] = await drizzle(env.DB)
    .select({ material })
    .from(material)
    .innerJoin(profile, eq(profile.id, material.profileId))
    .where(
      and(eq(material.id, lessonId), eq(profile.userId, tutorId), eq(profile.classroomId, classId)),
    );
  return row?.material ?? null;
}

/** The lesson as the list of the class shows it now. */
async function shownLesson(env: Env, tutorId: string, classId: string, lessonId: string) {
  const lessons = await lessonsOf(env, tutorId, classId);
  return done(lessons.find((lesson) => lesson.id === lessonId)!);
}

/** «Проверьте» or «Выдан», with no «Сделать заново» on its way. */
const checkable = (lesson: typeof material.$inferSelect) =>
  lesson.status === "digestReady" && lesson.redoState === null;

/**
 * «Выдать классу»: the ticked learners get the lesson, after its words and rules went into the
 * «Учебник» and «Словарь» of the class. The Processing of the lesson does both. A lesson given to
 * each learner of the class goes to the learners who come later too.
 */
export async function giveLesson(
  env: Env,
  tutorId: string,
  classId: string,
  lessonId: string,
  request: GiveLessonRequest,
): Promise<TutorResult<ClassLesson>> {
  if (!(await ownClass(env, tutorId, classId))) return refused(404, CLASS_NOT_FOUND);
  const lesson = await classLesson(env, tutorId, classId, lessonId);
  if (!lesson) return refused(404, LESSON_NOT_FOUND);
  if (lesson.givenAt) return refused(400, LESSON_ALREADY_GIVEN);
  // A «pending» Textbook means the Processing still runs.
  if (!checkable(lesson) || lesson.textbookStatus === "pending") {
    return refused(400, LESSON_NOT_READY);
  }
  const members = await currentMembers(env, classId);
  const ticked = [...new Set(request.learnerIds)];
  if (ticked.some((id) => !members.some((m) => m.id === id))) {
    return refused(400, LEARNER_NOT_FOUND);
  }
  if (members.length && !ticked.length) return refused(400, NO_LEARNER_TICKED);
  const d = drizzle(env.DB);
  await startClassMerge(env, lessonId, [
    d
      .update(material)
      .set({ givenAt: new Date(), givenToAll: ticked.length === members.length })
      .where(eq(material.id, lessonId)),
    ...ticked.map((memberId) =>
      d.insert(lessonGiven).values({ materialId: lessonId, memberId }).onConflictDoNothing(),
    ),
  ]);
  return shownLesson(env, tutorId, classId, lessonId);
}

/**
 * «Сохранить»: the corrected lesson takes the place of the old one. Learners who have a given lesson
 * read it at once, and the Processing of the lesson then corrects their rules and words.
 */
export async function correctLesson(
  env: Env,
  tutorId: string,
  classId: string,
  lessonId: string,
  request: CorrectLessonRequest,
): Promise<TutorResult<ClassLesson>> {
  if (!(await ownClass(env, tutorId, classId))) return refused(404, CLASS_NOT_FOUND);
  const lesson = await classLesson(env, tutorId, classId, lessonId);
  if (!lesson) return refused(404, LESSON_NOT_FOUND);
  if (!checkable(lesson)) return refused(400, LESSON_NOT_READY);
  const d = drizzle(env.DB);
  const title = request.topic.trim() || null;
  const digest = JSON.stringify(request.digest);
  // The copies in the class; a removed learner keeps the lesson they had.
  const copies = d
    .select({ id: material.id })
    .from(material)
    .innerJoin(profile, eq(profile.id, material.profileId))
    .where(and(eq(material.originId, lessonId), isNotNull(profile.classroomId)));
  const changes = [
    d.update(materialDigest).set({ digest }).where(eq(materialDigest.materialId, lessonId)),
    d.update(material).set({ title }).where(eq(material.id, lessonId)),
    d.update(materialDigest).set({ digest }).where(inArray(materialDigest.materialId, copies)),
    d.update(material).set({ title }).where(inArray(material.id, copies)),
  ] as const;
  if (lesson.givenAt) await startClassMerge(env, lessonId, [...changes]);
  else await d.batch([...changes]);
  return shownLesson(env, tutorId, classId, lessonId);
}

/**
 * Gives a member the lessons given before they came: those given to the whole class, and those
 * ticked for them. The entry by a link calls it. A lesson whose rules and words are on their way
 * comes with the run that makes them.
 */
export async function giveEarlierLessons(env: Env, memberId: string): Promise<void> {
  const d = drizzle(env.DB);
  const lessons = await d
    .select({ id: material.id })
    .from(classMember)
    .innerJoin(classroom, eq(classroom.id, classMember.classroomId))
    .innerJoin(
      profile,
      and(eq(profile.classroomId, classroom.id), eq(profile.userId, classroom.tutorId)),
    )
    .innerJoin(material, eq(material.profileId, profile.id))
    .leftJoin(textbookEdit, eq(textbookEdit.materialId, material.id))
    .where(
      and(
        eq(classMember.id, memberId),
        isNull(classMember.removedAt),
        isNotNull(material.givenAt),
        // Its «Правка Учебника» went in, or it is a retelling, which has none.
        or(isNotNull(textbookEdit.materialId), isNull(material.textbookStatus)),
      ),
    )
    .orderBy(asc(material.givenAt));
  for (const { id } of lessons) await deliverLesson(env, id, forgetHelpStatements, memberId);
}
