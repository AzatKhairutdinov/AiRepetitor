// The classes of a Tutor and their learners.
import { and, asc, eq, isNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type {
  AddLearnerRequest,
  ClassLanguage,
  ClassLearner,
  Classroom,
  ClassroomList,
  CreateClassRequest,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { classMember, classroom, profile } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { CLASS_NOT_FOUND, LEARNER_NOT_FOUND, NAME_MISSING } from "../../shared/reasons.ts";
import { openClassProfile, releaseClassProfile } from "../profiles/index.ts";
import { forgetMemberMistakes } from "../workouts/index.ts";
import { ownClass } from "./access.ts";
import { linkEnd } from "./link.ts";
import { type TutorResult, done, refused } from "./result.ts";

type Room = typeof classroom.$inferSelect;
type Member = typeof classMember.$inferSelect;

/** The members of a class who are not removed, in the order they were added. */
export const currentMembers = (env: Env, classId: string) =>
  drizzle(env.DB)
    .select()
    .from(classMember)
    .where(and(eq(classMember.classroomId, classId), isNull(classMember.removedAt)))
    .orderBy(asc(classMember.createdAt));

export const toLearner = (member: Pick<Member, "id" | "name" | "userId">): ClassLearner => ({
  id: member.id,
  name: member.name,
  entered: member.userId !== null,
});

const toClassroom = (room: Room, profileId: string, members: Member[]): Classroom => ({
  id: room.id,
  name: room.name,
  language: room.language as ClassLanguage,
  profileId,
  createdAt: room.createdAt.toISOString(),
  learners: members.map(toLearner),
});

/** The classes of the Tutor, the oldest first, each with its current learners. */
export async function listClasses(env: Env, tutorId: string): Promise<ClassroomList> {
  const d = drizzle(env.DB);
  // Not a batch: D1 gives its rows by column name, so the two `id`s of a join would become one.
  const [rooms, members] = await Promise.all([
    d
      .select({ room: classroom, profileId: profile.id })
      .from(classroom)
      .innerJoin(
        profile,
        and(eq(profile.classroomId, classroom.id), eq(profile.userId, classroom.tutorId)),
      )
      .where(eq(classroom.tutorId, tutorId))
      .orderBy(asc(classroom.createdAt)),
    d
      .select({ member: classMember })
      .from(classMember)
      .innerJoin(classroom, eq(classroom.id, classMember.classroomId))
      .where(and(eq(classroom.tutorId, tutorId), isNull(classMember.removedAt)))
      .orderBy(asc(classMember.createdAt)),
  ]);
  return {
    items: rooms.map(({ room, profileId }) =>
      toClassroom(
        room,
        profileId,
        members.flatMap(({ member }) => (member.classroomId === room.id ? [member] : [])),
      ),
    ),
  };
}

/** A new class with the Tutor's notebook of it, for its lessons. */
export async function createClass(
  env: Env,
  tutorId: string,
  request: CreateClassRequest,
): Promise<TutorResult<Classroom>> {
  const name = request.name.trim();
  if (!name) return refused(400, NAME_MISSING);
  const [room] = await drizzle(env.DB)
    .insert(classroom)
    .values({ id: crypto.randomUUID(), tutorId, name, language: request.language })
    .returning();
  const notebook = await openClassProfile(env, tutorId, room!.id);
  return done(toClassroom(room!, notebook!.id, []));
}

/** «Добавить в класс»: by name only. The learner gets a link that works 7 days. */
export async function addLearner(
  env: Env,
  tutorId: string,
  classId: string,
  request: AddLearnerRequest,
): Promise<TutorResult<ClassLearner>> {
  if (!(await ownClass(env, tutorId, classId))) return refused(404, CLASS_NOT_FOUND);
  const name = request.name.trim();
  if (!name) return refused(400, NAME_MISSING);
  const member = { id: crypto.randomUUID(), name, userId: null };
  await drizzle(env.DB)
    .insert(classMember)
    .values({ ...member, classroomId: classId, linkExpiresAt: linkEnd() });
  return done(toLearner(member));
}

/**
 * «Убрать из класса»: the membership ends, and the class notebook of the person becomes an own one
 * with all its content. Only the kept mistakes go.
 */
export async function removeLearner(
  env: Env,
  tutorId: string,
  classId: string,
  learnerId: string,
): Promise<TutorResult<null>> {
  if (!(await ownClass(env, tutorId, classId))) return refused(404, CLASS_NOT_FOUND);
  const d = drizzle(env.DB);
  const [member] = await d
    .update(classMember)
    .set({ removedAt: new Date(), linkExpiresAt: null })
    .where(
      and(
        eq(classMember.id, learnerId),
        eq(classMember.classroomId, classId),
        isNull(classMember.removedAt),
      ),
    )
    .returning({ userId: classMember.userId });
  if (!member) return refused(404, LEARNER_NOT_FOUND);
  const { userId } = member;
  // The Tutor's notebook of the class stays with the class.
  if (!userId || userId === tutorId) return done(null);
  // Looked up first: the release takes the notebook out of the class.
  const [notebook] = await d
    .select({ id: profile.id })
    .from(profile)
    .where(and(eq(profile.userId, userId), eq(profile.classroomId, classId)));
  await releaseClassProfile(env, userId, classId);
  await forgetMemberMistakes(env, learnerId, notebook?.id);
  return done(null);
}
