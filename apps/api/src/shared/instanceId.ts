import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { material } from "../db/schema.ts";
import type { Env } from "./env.ts";

/** The id of the first Workflow run of a Material's Processing. */
export const instanceId = (materialId: string) => `material-${materialId}`;

/** A Workflow id cannot be used twice, so a run that starts again gets an id of its own. */
export const newRunId = (materialId: string) =>
  `${instanceId(materialId)}-${crypto.randomUUID().slice(0, 8)}`;

/**
 * The run that holds the Material's Processing now: the id the Material stores, or the first
 * run's id for a Material that stored none. Shared by every scope that wakes it.
 */
export async function processingInstance(env: Env, materialId: string) {
  const [row] = await drizzle(env.DB)
    .select({ runId: material.processingRunId })
    .from(material)
    .where(eq(material.id, materialId));
  return runInstance(env, materialId, row?.runId ?? null);
}

/** The Material's run when its stored id is known already (a caller that read the row). */
export const runInstance = (env: Env, materialId: string, runId: string | null) =>
  env.PROCESSING.get(runId ?? instanceId(materialId));
