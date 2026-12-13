// Queues of a Profile. Processing of its Materials starts at once and Digests are written in
// parallel. Textbook edits go strictly one at a time, in upload order: the Profile is held by the
// Material whose Digest goes into the Textbook now. Different Profiles never wait for each other.
import { and, asc, eq, exists, isNull, notInArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { RETRY_EVENT_TYPE, TEXTBOOK_TURN_EVENT_TYPE } from "@airepetitor/flows";
import { material, materialFlow, profile } from "../db/schema.ts";
import type { Env } from "../env.ts";

export const instanceId = (materialId: string) => `material-${materialId}`;

/**
 * Starts the Processing of every queued Material of the Profile: a new Workflow, or, for a
 * Material back from «Повторить», a wake of the one waiting in «Ошибка». A Material that could not
 * be started stays queued for the next upload or finish in the Profile.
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
      if (flow) {
        const instance = await env.PROCESSING.get(instanceId(id));
        await instance.sendEvent({ type: RETRY_EVENT_TYPE, payload: {} });
      } else {
        await env.PROCESSING.create({ id: instanceId(id), params: { materialId: id } });
      }
    } catch (error) {
      await d.update(material).set({ status: "queued" }).where(eq(material.id, id));
      failure ??= error;
    }
  }
  if (failure) throw failure;
}

/** «Повторить» started this Material again: its Workflow may leave «Ошибка». */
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
  // A holder whose edit is over (or that is gone) never frees the Profile itself any more.
  await d
    .update(profile)
    .set({ activeMaterialId: null })
    .where(and(eq(profile.id, profileId), notInArray(profile.activeMaterialId, waiting)));
  const [next] = await d
    .select({ id: material.id, status: material.status })
    .from(material)
    .where(and(eq(material.profileId, profileId), eq(material.textbookStatus, "pending")))
    .orderBy(asc(material.textbookQueuedAt), asc(material.createdAt))
    .limit(1);
  if (!next || next.status !== "digestReady") return;

  // Taken only while `next` still waits: its edit may have ended since it was read.
  const taken = await d
    .update(profile)
    .set({ activeMaterialId: next.id })
    .where(
      and(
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
      ),
    )
    .run();
  if (taken.meta.changes !== 1) return; // A Textbook edit is running.

  try {
    const instance = await env.PROCESSING.get(instanceId(next.id));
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

/** Frees the Profile if this Material holds it, then gives it to the next Textbook edit. */
export async function finishTextbookEdit(env: Env, materialId: string): Promise<void> {
  const d = drizzle(env.DB);
  const [row] = await d
    .select({ profileId: material.profileId })
    .from(material)
    .where(eq(material.id, materialId));
  if (!row) return;
  await d
    .update(profile)
    .set({ activeMaterialId: null })
    .where(and(eq(profile.id, row.profileId), eq(profile.activeMaterialId, materialId)));
  await takeTextbookTurn(env, row.profileId);
}

/** The queue gave this Material its Profile: its Digest goes into the Textbook now. */
export async function holdsTextbookTurn(env: Env, materialId: string): Promise<boolean> {
  const [row] = await drizzle(env.DB)
    .select({ id: profile.id })
    .from(profile)
    .innerJoin(material, eq(material.profileId, profile.id))
    .where(and(eq(material.id, materialId), eq(profile.activeMaterialId, materialId)));
  return Boolean(row);
}

/** The Material's «Повторить» of its Textbook edit came: it waits for its turn again. */
export async function textbookResumed(env: Env, materialId: string): Promise<boolean> {
  const [row] = await drizzle(env.DB)
    .select({ textbookStatus: material.textbookStatus })
    .from(material)
    .where(eq(material.id, materialId));
  return row?.textbookStatus === "pending";
}
