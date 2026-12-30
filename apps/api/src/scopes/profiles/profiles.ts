// The notebooks of a person. An own notebook has no class. A class notebook holds the lessons of
// one class: the Tutor has one for the class, and each member has one.
import { and, asc, eq, isNull, ne, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { alias } from "drizzle-orm/sqlite-core";
import type {
  LanguageCode,
  Profile,
  ProfileList,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { user } from "../../db/auth-schema.ts";
import { classroom, profile } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { accountState, shownName } from "../auth/index.ts";
import { languageName } from "./languages.ts";

type Row = typeof profile.$inferSelect;

const toProfile = (row: Row): Profile => ({
  id: row.id,
  language: row.language as LanguageCode,
  name: languageName(row.language as LanguageCode),
  createdAt: row.createdAt.toISOString(),
  ...(row.classroomId && { classroomId: row.classroomId }),
  ...(row.readOnly && { readOnly: true }),
  ...(row.formerClass && { formerClass: row.formerClass }),
  ...(row.removalMessageDue && { removalMessageDue: true }),
});

const db = (env: Env) => drizzle(env.DB);

/** The own notebooks of a person, a former class notebook included, and the pending message. */
async function ownNotebooks(env: Env, userId: string) {
  const rows = await db(env)
    .select()
    .from(profile)
    .where(and(eq(profile.userId, userId), isNull(profile.classroomId)))
    .orderBy(asc(profile.createdAt));
  return {
    items: rows.map(toProfile),
    removalMessageDue: rows.some((row) => row.removalMessageDue),
  };
}

/** The notebooks of the classes that the person is a member of. */
async function classNotebooks(env: Env, userId: string): Promise<ProfileList["classes"]> {
  const rows = await db(env)
    .select({ notebook: profile, className: classroom.name, tutor: user })
    .from(profile)
    .innerJoin(classroom, eq(classroom.id, profile.classroomId))
    .innerJoin(user, eq(user.id, classroom.tutorId))
    // The Tutor's own notebook of a class is part of the cabinet, not a class of the Tutor.
    .where(and(eq(profile.userId, userId), ne(classroom.tutorId, userId)))
    .orderBy(asc(profile.createdAt));
  return rows.map(({ notebook, className, tutor }) => ({
    ...toProfile(notebook),
    className,
    tutorName: shownName(tutor),
  }));
}

/** The Tutor of the class of each notebook of a person; null for an own notebook. */
async function notebookTutors(env: Env, userId: string): Promise<(string | null)[]> {
  const rows = await db(env)
    .selectDistinct({ tutorId: classroom.tutorId })
    .from(profile)
    .leftJoin(classroom, eq(classroom.id, profile.classroomId))
    .where(eq(profile.userId, userId));
  return rows.map((row) => row.tutorId);
}

/**
 * Whether a link of this Tutor may set a new password: the account has no e-mail, and no notebook
 * outside the classes of this Tutor. So a link never opens another notebook.
 */
export async function linkSetsPassword(env: Env, userId: string, tutorId: string) {
  const { email } = await accountState(env, userId);
  return !email && (await notebookTutors(env, userId)).every((tutor) => tutor === tutorId);
}

/** Who gives a new password: the one Tutor whose link may set it, else the owner of the app. */
async function newPasswordFrom(
  env: Env,
  userId: string,
  email: string | undefined,
  inClass: boolean,
): Promise<ProfileList["newPasswordFrom"]> {
  if (email) return inClass ? "owner" : undefined;
  const tutors = await notebookTutors(env, userId);
  return tutors.length === 1 && tutors[0] ? "tutor" : "owner";
}

/** What the screens read about the notebooks and the account of a person. */
export async function listProfiles(env: Env, userId: string): Promise<ProfileList> {
  const [own, classes, account] = await Promise.all([
    ownNotebooks(env, userId),
    classNotebooks(env, userId),
    accountState(env, userId),
  ]);
  const source = await newPasswordFrom(env, userId, account.email, classes.length > 0);
  return { ...own, classes, ...account, ...(source && { newPasswordFrom: source }) };
}

/** A Profile of this Learner, or null; another Learner's Profile looks the same as a missing one. */
export async function findProfile(env: Env, userId: string, id: string): Promise<Profile | null> {
  const [row] = await db(env)
    .select()
    .from(profile)
    .where(and(eq(profile.id, id), eq(profile.userId, userId)));
  return row ? toProfile(row) : null;
}

/** Creates a Profile, or returns null when this Learner already studies the language. */
export async function createProfile(
  env: Env,
  userId: string,
  language: LanguageCode,
): Promise<Profile | null> {
  const [row] = await db(env)
    .insert(profile)
    .values({ id: crypto.randomUUID(), userId, language })
    // No conflict target: the index of own notebooks is partial, and Drizzle writes the condition
    // of a target where SQLite does not take it. The only other unique value is the new id.
    .onConflictDoNothing()
    .returning();
  return row ? toProfile(row) : null;
}

/**
 * The notebook of a person for a class, made on the first call: one for the Tutor and one for each
 * member. Null when the class does not exist.
 */
export async function openClassProfile(
  env: Env,
  userId: string,
  classroomId: string,
): Promise<Profile | null> {
  const d = db(env);
  const [room] = await d
    .select({ language: classroom.language })
    .from(classroom)
    .where(eq(classroom.id, classroomId));
  if (!room) return null;
  await d
    .insert(profile)
    .values({ id: crypto.randomUUID(), userId, classroomId, language: room.language })
    .onConflictDoNothing();
  const [row] = await d
    .select()
    .from(profile)
    .where(and(eq(profile.userId, userId), eq(profile.classroomId, classroomId)));
  return row ? toProfile(row) : null;
}

/**
 * The class notebook of a removed member becomes an own notebook and keeps all its content. Beside
 * a writable own notebook of the same language, it is read-only and keeps the name of the class.
 * The person reads the removal message once. Does nothing without such a notebook.
 */
export async function releaseClassProfile(
  env: Env,
  userId: string,
  classroomId: string,
): Promise<void> {
  const d = db(env);
  const own = alias(profile, "own");
  const writableOwn = d
    .select({ id: own.id })
    .from(own)
    .where(
      and(
        eq(own.userId, profile.userId),
        eq(own.language, profile.language),
        isNull(own.classroomId),
        eq(own.readOnly, false),
      ),
    );
  const className = d
    .select({ name: classroom.name })
    .from(classroom)
    .where(eq(classroom.id, profile.classroomId));
  // One statement: a new own notebook cannot come between the look and the change.
  await d
    .update(profile)
    .set({
      classroomId: null,
      readOnly: sql`exists ${writableOwn}`,
      formerClass: sql`case when exists ${writableOwn} then ${className} end`,
      removalMessageDue: true,
    })
    .where(and(eq(profile.userId, userId), eq(profile.classroomId, classroomId)));
}

/** The person has read «Вы больше не в классе». */
export async function readRemovalMessage(env: Env, userId: string): Promise<void> {
  await db(env).update(profile).set({ removalMessageDue: false }).where(eq(profile.userId, userId));
}
