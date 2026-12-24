// Queues of a Profile. Processing of its Materials starts at once and Digests are written in
// parallel. Textbook edits go strictly one at a time, in upload order: the Profile is held by the
// Material whose Digest goes into the Textbook now. Different Profiles never wait for each other.
import { and, asc, eq, exists, inArray, isNull, notInArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { RETRY_EVENT_TYPE, TEXTBOOK_TURN_EVENT_TYPE } from "@airepetitor/flows";
import { material, materialFlow, profile } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { processingInstance } from "../../shared/instanceId.ts";
import { runIsAlive, startFirstRun, startResumedRun } from "./runs.ts";

/**
 * Starts the Processing of every queued Material of the Profile: a new Workflow, or, for a
 * Material back from «Повторить» or «Всё равно разобрать», a wake of the one that waits for the
 * Learner, or a new run from the saved flow when that one is gone (an app restart killed it). A
 * Material that could not be started stays queued for the next upload or finish in the Profile.
 */
export async function startQueuedMaterials(env: Env, profileId: string): Promise<void> {
  const d = drizzle(env.DB);
  const queued = await d
    .select({ id: material.id })
    .from(material)
    .where(and(eq(material.profileId, profileId), eq(material.status, "queued")))
    .orderBy(asc(material.createdAt));
  let failure: unknown = null;
  for (const { id } of queued) {
    const [taken] = await d
      .update(material)
      .set({ status: "processing" })
      .where(and(eq(material.id, id), eq(material.status, "queued")))
      .returning({ id: material.id });
    if (!taken) continue; // Another request started it.
    try {
      const [flow] = await d
        .select({ materialId: materialFlow.materialId })
        .from(materialFlow)
        .where(eq(materialFlow.materialId, id));
      if (!flow) {
        await startFirstRun(env, id);
      } else if (await runIsAlive(env, id)) {
        const instance = await processingInstance(env, id);
        await instance.sendEvent({ type: RETRY_EVENT_TYPE, payload: {} });
      } else {
        await startResumedRun(env, id);
      }
    } catch (error) {
      await d.update(material).set({ status: "queued" }).where(eq(material.id, id));
      failure ??= error;
    }
  }
  if (failure) throw failure;
}

/** «Повторить» or «Всё равно разобрать» started this Material again: its Workflow may go on. */
export async function isResumed(env: Env, materialId: string): Promise<boolean> {
  const [row] = await drizzle(env.DB)
    .select({ status: material.status })
    .from(material)
    .where(eq(material.id, materialId));
  return row?.status === "processing";
}

/**
 * Gives the Profile to the next Textbook edit, if the Profile is free: the Material that has
 * waited longest to go into the Textbook (by upload, or by its last «Повторить» of the edit).
 * When that one has no Digest yet, nobody goes before it.
 */
export async function takeTextbookTurn(env: Env, profileId: string): Promise<void> {
  const d = drizzle(env.DB);
  const waiting = d
    .select({ id: material.id })
    .from(material)
    .where(and(eq(material.profileId, profileId), eq(material.textbookStatus, "pending")));
  // One call: a holder whose edit is over (or that is gone) never frees the Profile itself any
  // more, and the next Material is read after that.
  const [, [next]] = await d.batch([
    d
      .update(profile)
      .set({ activeMaterialId: null })
      .where(and(eq(profile.id, profileId), notInArray(profile.activeMaterialId, waiting))),
    d
      .select({ id: material.id, status: material.status })
      .from(material)
      .where(and(eq(material.profileId, profileId), eq(material.textbookStatus, "pending")))
      .orderBy(asc(material.textbookQueuedAt), asc(material.createdAt))
      .limit(1),
  ]);
  if (!next || next.status !== "digestReady") return;

  // Taken only while `next` still waits: its edit may have ended since it was read.
  const free = and(
    eq(profile.id, profileId),
    isNull(profile.activeMaterialId),
    exists(
      d
        .select({ id: material.id })
        .from(material)
        .where(
          and(
            eq(material.id, next.id),
            eq(material.textbookStatus, "pending"),
            eq(material.status, "digestReady"),
          ),
        ),
    ),
  );
  // The turn is progress of `next`: after a long wait it must not look quiet to restart recovery.
  // The mark goes first, in the same call, since the take ends the condition of both.
  const [, taken] = await d.batch([
    d
      .update(materialFlow)
      .set({ updatedAt: new Date() })
      .where(
        and(
          eq(materialFlow.materialId, next.id),
          exists(d.select({ id: profile.id }).from(profile).where(free)),
        ),
      ),
    d.update(profile).set({ activeMaterialId: next.id }).where(free).returning({ id: profile.id }),
  ]);
  if (taken.length !== 1) return; // A Textbook edit is running.

  try {
    const instance = await processingInstance(env, next.id);
    await instance.sendEvent({ type: TEXTBOOK_TURN_EVENT_TYPE, payload: {} });
  } catch (error) {
    // Free the Profile, so the next finish or the waiting Material's daily look tries again.
    await d
      .update(profile)
      .set({ activeMaterialId: null })
      .where(and(eq(profile.id, profileId), eq(profile.activeMaterialId, next.id)));
    throw error;
  }
}

/**
 * Frees the Profile if this Material holds it, then gives it to the next Textbook edit. A Material
 * that is gone frees nothing. The Profile is read and freed in one call.
 */
export async function finishTextbookEdit(env: Env, materialId: string): Promise<void> {
  const d = drizzle(env.DB);
  const profileOfMaterial = d
    .select({ id: material.profileId })
    .from(material)
    .where(eq(material.id, materialId));
  const [[row]] = await d.batch([
    d.select({ profileId: material.profileId }).from(material).where(eq(material.id, materialId)),
    d
      .update(profile)
      .set({ activeMaterialId: null })
      .where(and(eq(profile.activeMaterialId, materialId), inArray(profile.id, profileOfMaterial))),
  ]);
  if (!row) return;
  await takeTextbookTurn(env, row.profileId);
}

/**
 * The Material's Profile, and whether the queue gave the Material that Profile: its Digest goes
 * into the Textbook now. `null` when the Material is gone.
 */
export async function textbookTurnOf(
  env: Env,
  materialId: string,
): Promise<{ profileId: string; holds: boolean } | null> {
  const [row] = await drizzle(env.DB)
    .select({ profileId: profile.id, activeMaterialId: profile.activeMaterialId })
    .from(material)
    .innerJoin(profile, eq(material.profileId, profile.id))
    .where(eq(material.id, materialId));
  return row ? { profileId: row.profileId, holds: row.activeMaterialId === materialId } : null;
}

/** The Material's «Повторить» of its Textbook edit came: it waits for its turn again. */
export async function textbookResumed(env: Env, materialId: string): Promise<boolean> {
  const [row] = await drizzle(env.DB)
    .select({ textbookStatus: material.textbookStatus })
    .from(material)
    .where(eq(material.id, materialId));
  return row?.textbookStatus === "pending";
}
