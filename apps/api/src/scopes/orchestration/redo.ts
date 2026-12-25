// «Сделать заново» in a run of Processing. The redo state of the Material moves apart from its
// status: the old lesson stays shown until the new one takes its place.
import { and, eq, ne } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { material } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { flowRunId } from "../../shared/instanceId.ts";
import { redoFactsOf } from "../../shared/redo.ts";
import { readAgain } from "../extraction/index.ts";
import { changeAndTakeTurn, finishTextbookEdit } from "./queue.ts";

/**
 * What a run has to know of the redo it works on; null when the Material has none. A run from the
 * beginning (`fromStart`) sends the files back to be read, so no result of the reading comes
 * before the run that waits for it.
 */
export async function redoOfRun(env: Env, materialId: string, fromStart: boolean) {
  const [row] = await drizzle(env.DB)
    .select({
      state: material.redoState,
      facts: material.redoFacts,
      forced: material.forced,
      runId: material.processingRunId,
    })
    .from(material)
    .where(eq(material.id, materialId));
  const facts = row && redoFactsOf({ redoFacts: row.facts });
  if (!row?.state || !facts) return null;
  if (fromStart) await readAgain(env, materialId);
  return {
    /** Tells the Chat Messages of this run from those of the lesson before. */
    run: flowRunId(materialId, row.runId, "redo"),
    forced: row.forced,
    readBefore: facts.readBefore,
    fullBefore: facts.fullBefore,
  };
}

/**
 * The redo takes its place in the Textbook queue. True when its edit is in already, so there is
 * nothing left to queue. A repeat changes nothing.
 */
export async function queueRedoEdit(env: Env, materialId: string): Promise<boolean> {
  const [row] = await drizzle(env.DB)
    .select({ state: material.redoState })
    .from(material)
    .where(eq(material.id, materialId));
  if (row?.state === "swapped") return true;
  await changeAndTakeTurn(env, materialId, {
    redoState: "editing",
    textbookQueuedAt: new Date(),
  });
  return false;
}

/** The redo stopped: the old lesson stays, with `reason` and «Повторить». */
export async function failRedo(env: Env, materialId: string, reason: string): Promise<void> {
  await drizzle(env.DB)
    .update(material)
    .set({ redoState: "failed", redoReason: reason })
    // A redo whose new content is in place did not fail.
    .where(and(eq(material.id, materialId), ne(material.redoState, "swapped")));
  await finishTextbookEdit(env, materialId);
}

/** «Повторить» of a failed redo came: its run may go on. */
export async function redoResumed(env: Env, materialId: string): Promise<boolean> {
  const [row] = await drizzle(env.DB)
    .select({ state: material.redoState })
    .from(material)
    .where(eq(material.id, materialId));
  return row?.state === "running";
}
