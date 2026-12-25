// The end of a Material's Processing, written by the run that reached it, or by restart recovery
// when a restart stopped that run first.
import type { MaterialProcessingContext, PersistedFlow } from "@airepetitor/flows";
import { sql } from "drizzle-orm";
import { material } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { PROCESSING_BROKE } from "../../shared/reasons.ts";
import { finishTextbookEdit } from "./queue.ts";

/** Material status for each final state. */
const FINAL_STATUS: Record<string, "digestReady"> = { done: "digestReady" };

/** Writes the Material's final status and gives its Textbook turn on. A repeat changes nothing. */
export async function finishProcessing(
  env: Env,
  materialId: string,
  ended: PersistedFlow,
): Promise<void> {
  // Only the final states reach here; anything else would be a machine bug.
  const status = FINAL_STATUS[ended.value];
  const { textbook } = ended.context as MaterialProcessingContext;
  await finishTextbookEdit(
    env,
    materialId,
    status
      ? {
          status,
          errorReason: null,
          textbookStatus: textbook,
          // Set when the Digest was first shown; a retelling is first shown here. The originals
          // are kept for their time from it (lifecycle/retention.ts).
          processedAt: sql`coalesce(${material.processedAt}, ${Date.now()})`,
        }
      : { status: "failed", errorReason: PROCESSING_BROKE, textbookStatus: null },
  );
}
