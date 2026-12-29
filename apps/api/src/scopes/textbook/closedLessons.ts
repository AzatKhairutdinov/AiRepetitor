// The lessons of a class are closed for a person who was removed from it: only free help stays on
// them, and no model is called for them. This is the one place of that rule, so that a later
// subscription can open them here (ADR 0074).
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { material, profile } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";

/**
 * Tells of the lessons of a Profile that give one thing, a lesson, a rule or a word, whether they
 * close it: each of them is a copy of a class lesson, in a notebook that left its class. So what an
 * own lesson also gives stays open.
 */
export async function classLessonsClosed(
  env: Env,
  profileId: string,
): Promise<(materialIds: readonly string[]) => boolean> {
  const rows = await drizzle(env.DB)
    .select({ id: material.id })
    .from(material)
    .innerJoin(profile, eq(profile.id, material.profileId))
    .where(
      and(eq(profile.id, profileId), isNull(profile.classroomId), isNotNull(material.originId)),
    );
  const closed = new Set(rows.map((r) => r.id));
  return (materialIds) => materialIds.length > 0 && materialIds.every((id) => closed.has(id));
}
