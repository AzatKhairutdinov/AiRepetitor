// Queues of a Profile. Processing of its Materials starts at once and Digests are written in
// parallel. Textbook edits go strictly one at a time, in upload order: the Profile is held by the
// Material whose Digest goes into the Textbook now. Different Profiles never wait for each other.
import { type SQLWrapper, and, asc, eq, exists, inArray, isNull, notInArray, or } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { SQLiteUpdateSetSource } from "drizzle-orm/sqlite-core";
import { RETRY_EVENT_TYPE, TEXTBOOK_TURN_EVENT_TYPE } from "@airepetitor/flows";
import { material, materialFlow, profile } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { processingInstance, runInstance } from "../../shared/instanceId.ts";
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

type Db = ReturnType<typeof drizzle>;

/**
 * The Material waits for its Textbook edit. A redo keeps the Textbook status of the old lesson,
 * so its own state says that it waits.
 */
export const waitsForTextbook = () =>
  or(eq(material.textbookStatus, "pending"), eq(material.redoState, "editing"));

/** What a step writes to its Material in the call that reads the queue. */
type MaterialChange = SQLiteUpdateSetSource<typeof material>;

/**
 * The statements that read the queue of a Profile, for one batch: a holder whose edit is over (or
 * that is gone) never frees the Profile itself any more, so it is freed first, and the next
 * Material is read after that, with the holder of the Profile.
 */
function queueRead(d: Db, profileId: string | SQLWrapper) {
  const waits = and(eq(material.profileId, profileId), waitsForTextbook());
  const waiting = d.select({ id: material.id }).from(material).where(waits);
  return [
    d
      .update(profile)
      .set({ activeMaterialId: null })
      .where(and(eq(profile.id, profileId), notInArray(profile.activeMaterialId, waiting))),
    d
      .select({
        id: material.id,
        status: material.status,
        runId: material.processingRunId,
        holder: profile.activeMaterialId,
      })
      .from(material)
      .innerJoin(profile, eq(profile.id, material.profileId))
      .where(waits)
      .orderBy(asc(material.textbookQueuedAt), asc(material.createdAt))
      .limit(1),
  ] as const;
}

/** The Material that waits longest, as `queueRead` reads it. */
type Next = Awaited<ReturnType<typeof queueRead>[1]>[number];

/**
 * Gives the Profile to `next` and wakes its run, when the Profile is free. When `next` has no
 * Digest yet, nobody goes before it.
 */
async function giveTurn(env: Env, profileId: string, next: Next | undefined): Promise<void> {
  if (!next || next.status !== "digestReady" || next.holder !== null) return;
  const d = drizzle(env.DB);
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
            waitsForTextbook(),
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
    const instance = await runInstance(env, next.id, next.runId);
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
 * Gives the Profile to the next Textbook edit, if the Profile is free: the Material that has
 * waited longest to go into the Textbook (by upload, or by its last «Повторить» of the edit).
 */
export async function takeTextbookTurn(env: Env, profileId: string): Promise<void> {
  const d = drizzle(env.DB);
  const [, [next]] = await d.batch(queueRead(d, profileId));
  await giveTurn(env, profileId, next);
}

/**
 * Writes `change` to the Material, then gives its Profile to the next Textbook edit, as
 * `takeTextbookTurn` does. The write and the read of the queue are one call.
 */
export async function changeAndTakeTurn(
  env: Env,
  materialId: string,
  change: MaterialChange,
): Promise<void> {
  const d = drizzle(env.DB);
  const ofMaterial = eq(material.id, materialId);
  const profileOfMaterial = d.select({ id: material.profileId }).from(material).where(ofMaterial);
  const [[row], , [next]] = await d.batch([
    d.update(material).set(change).where(ofMaterial).returning({ profileId: material.profileId }),
    ...queueRead(d, profileOfMaterial),
  ]);
  if (!row) throw new Error(`Material ${materialId} not found`);
  await giveTurn(env, row.profileId, next);
}

/**
 * Frees the Profile if this Material holds it, then gives it to the next Textbook edit. A Material
 * that is gone frees nothing. `change` is written to the Material first. The write, the freeing
 * and the read of the queue are one call.
 */
export async function finishTextbookEdit(
  env: Env,
  materialId: string,
  change?: MaterialChange,
): Promise<void> {
  const d = drizzle(env.DB);
  const ofMaterial = eq(material.id, materialId);
  const profileOfMaterial = d.select({ id: material.profileId }).from(material).where(ofMaterial);
  const [[row], , , [next]] = await d.batch([
    change
      ? d
          .update(material)
          .set(change)
          .where(ofMaterial)
          .returning({ profileId: material.profileId })
      : d.select({ profileId: material.profileId }).from(material).where(ofMaterial),
    d
      .update(profile)
      .set({ activeMaterialId: null })
      .where(and(eq(profile.activeMaterialId, materialId), inArray(profile.id, profileOfMaterial))),
    ...queueRead(d, profileOfMaterial),
  ]);
  if (!row) return;
  await giveTurn(env, row.profileId, next);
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
