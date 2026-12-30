// Who may work in the cabinet: an account with Tutor access, and only in its own classes.
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { Context, Next } from "hono";
import { classroom } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { TUTOR_ONLY } from "../../shared/reasons.ts";
import { accountState, currentUserId, unauthorized } from "../auth/index.ts";

/** Middleware for /tutor/*: 401 without a session, 403 without Tutor access. */
export async function tutorOnly(c: Context, next: Next) {
  const userId = await currentUserId(c);
  if (!userId) return unauthorized(c);
  if (!(await accountState(c.env as Env, userId)).tutor) {
    return c.json({ message: TUTOR_ONLY }, 403);
  }
  await next();
}

/** The class of this Tutor; null for any other class. */
export async function ownClass(env: Env, tutorId: string, classId: string) {
  const [row] = await drizzle(env.DB)
    .select()
    .from(classroom)
    .where(and(eq(classroom.id, classId), eq(classroom.tutorId, tutorId)));
  return row ?? null;
}
