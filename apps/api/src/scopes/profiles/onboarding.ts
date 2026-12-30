import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type {
  LanguageCode,
  Onboarding,
  OnboardingStep,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { material, onboarding, profile } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";

type Row = typeof onboarding.$inferSelect;

const toOnboarding = (row: Row): Onboarding => ({
  step: row.step as OnboardingStep,
  ...(row.language ? { language: row.language as LanguageCode } : {}),
  ...(row.materialId ? { materialId: row.materialId } : {}),
});

const db = (env: Env) => drizzle(env.DB);

/** The record of this account, or null when it has saved none. */
export async function findOnboarding(env: Env, userId: string): Promise<Onboarding | null> {
  const [row] = await db(env).select().from(onboarding).where(eq(onboarding.userId, userId));
  return row ? toOnboarding(row) : null;
}

// Read from the tables: `intake` imports scopes that import this one, so a call of it is a cycle.
async function ownsMaterial(env: Env, userId: string, materialId: string) {
  const [row] = await db(env)
    .select({ id: material.id })
    .from(material)
    .innerJoin(profile, eq(profile.id, material.profileId))
    .where(and(eq(material.id, materialId), eq(profile.userId, userId)));
  return Boolean(row);
}

/**
 * Saves the whole record of this account over the one it had. Returns null and saves nothing when
 * the lesson is not one of this account; another Learner's lesson looks the same as a missing one.
 */
export async function saveOnboarding(
  env: Env,
  userId: string,
  { step, language, materialId }: Onboarding,
): Promise<Onboarding | null> {
  if (materialId !== undefined && !(await ownsMaterial(env, userId, materialId))) return null;
  const values = { step, language: language ?? null, materialId: materialId ?? null };
  const [row] = await db(env)
    .insert(onboarding)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: onboarding.userId, set: values })
    .returning();
  return toOnboarding(row!);
}
