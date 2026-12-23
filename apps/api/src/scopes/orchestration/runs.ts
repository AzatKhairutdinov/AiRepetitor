// The Workflow runs of Processing. A restart kills the runs that were working; a Material then gets
// a new run with a new id, which it stores (`material.processing_run_id`).
import { and, eq, isNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { material } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { instanceId, newRunId, processingInstance } from "../../shared/instanceId.ts";

/** Workflow statuses of a run that will never go on by itself. */
const ENDED = new Set(["errored", "terminated", "complete", "unknown"]);

/**
 * What the engine says of the Material's run. A run that cannot be found is "unknown": after a
 * restart the Workflow engine may not know it any more.
 */
export async function runStatus(env: Env, materialId: string): Promise<string> {
  try {
    return (await (await processingInstance(env, materialId)).status()).status;
  } catch {
    return "unknown";
  }
}

/** Whether the engine's status says the run will never go on by itself. */
export const runStatusEnded = (status: string) => ENDED.has(status);

/** Whether the Material's run can still receive events, by the engine's word alone. */
export async function runIsAlive(env: Env, materialId: string): Promise<boolean> {
  return !runStatusEnded(await runStatus(env, materialId));
}

/** Stops the Material's run, if the engine still holds it. Never throws: it may be gone already. */
export async function endRun(env: Env, materialId: string): Promise<void> {
  try {
    await (await processingInstance(env, materialId)).terminate();
  } catch (error) {
    console.warn("Could not end the run of Processing", materialId, error);
  }
}

/**
 * A run of the Material's Processing from the beginning, for a Material with no saved flow. It has
 * the id of the first run, or a new one when the Material stores an id already: that run saved
 * nothing, and a Workflow id cannot be used twice.
 */
export async function startFirstRun(env: Env, materialId: string): Promise<void> {
  const d = drizzle(env.DB);
  const [row] = await d
    .select({ runId: material.processingRunId })
    .from(material)
    .where(eq(material.id, materialId));
  const runId = row?.runId ? newRunId(materialId) : instanceId(materialId);
  await d.update(material).set({ processingRunId: runId }).where(eq(material.id, materialId));
  await env.PROCESSING.create({ id: runId, params: { materialId } });
}

/**
 * A new run that goes on from the saved flow of the Material, in place of the one it stores. The
 * caller ends the old run before. When another start replaced that run meanwhile, nothing is
 * started and the answer is false.
 */
export async function startResumedRun(env: Env, materialId: string): Promise<boolean> {
  const d = drizzle(env.DB);
  const [row] = await d
    .select({ runId: material.processingRunId })
    .from(material)
    .where(eq(material.id, materialId));
  if (!row) return false;
  const runId = newRunId(materialId);
  const [taken] = await d
    .update(material)
    .set({ processingRunId: runId })
    .where(
      and(
        eq(material.id, materialId),
        row.runId === null
          ? isNull(material.processingRunId)
          : eq(material.processingRunId, row.runId),
      ),
    )
    .returning({ id: material.id });
  if (!taken) return false;
  await env.PROCESSING.create({ id: runId, params: { materialId, resume: true } });
  return true;
}
