// After an app restart the Workflow runs that were working are dead, and their Materials hang.
// Once per start, every such Material gets a new run that goes on from its saved flow (ADR 0004).
import {
  type FlowStep,
  MATERIAL_PROCESSING_VERSION,
  MAX_AUTO_RETRIES,
  type MaterialProcessingContext,
  type PersistedFlow,
  advanceFlow,
  materialProcessing,
} from "@airepetitor/flows";
import { eq, or } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { material, materialFlow } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { RESTART_INTERRUPTED } from "../../shared/reasons.ts";
import { postMessages } from "../chat/index.ts";
import { saveMaterialFlow } from "../observability/index.ts";
import { sourcesToRetry } from "../extraction/index.ts";
import { finishTextbookEdit } from "./queue.ts";
import { endRun, runIsAlive, startResumedRun } from "./runs.ts";

type Saved = PersistedFlow<MaterialProcessingContext>;

/** States whose run a restart kills: a step or a pause is going on. */
const WORKING = new Set(["extracting", "digest", "retrying", "textbook", "textbookRetrying"]);

/** The Processing snapshot saved for the Material, or null: none, or one of an older machine. */
async function savedFlow(env: Env, materialId: string): Promise<Saved | null> {
  const [row] = await drizzle(env.DB)
    .select({ snapshot: materialFlow.snapshot, version: materialFlow.machineVersion })
    .from(materialFlow)
    .where(eq(materialFlow.materialId, materialId));
  if (!row || row.version !== MATERIAL_PROCESSING_VERSION) return null;
  return JSON.parse(row.snapshot) as Saved;
}

async function moveFlow(env: Env, materialId: string, from: Saved, to: FlowStep, event: string) {
  await saveMaterialFlow(env, {
    machine: materialProcessing,
    machineVersion: MATERIAL_PROCESSING_VERSION,
    materialId,
    from,
    to: to.snapshot,
    event,
  });
}

/**
 * The step a new run goes on from, and the saved flow moved to it. A step that was working is
 * entered again, as after the pause of an automatic retry, with no pause. A restart is not a
 * failure of the step, so it leaves the count of automatic retries as it was. A flow that waited
 * for «Повторить» goes on as the Learner's «Повторить» says: the new run is the one that
 * restarts it. Runs inside a step: a repeat starts from the same saved state.
 */
export async function resumeFlow(env: Env, materialId: string): Promise<FlowStep> {
  const saved = await savedFlow(env, materialId);
  if (!saved) throw new Error(`Material ${materialId} has no saved Processing to resume`);
  const { value } = saved;
  let to: FlowStep;
  let event: string;
  const retried = value === "failed" || value === "textbookFailed";
  if (retried) {
    event = "RETRY";
    to = advanceFlow(materialProcessing, saved, {
      type: "RETRY",
      sourceIds: await sourcesToRetry(env, materialId),
    });
  } else if (value === "retrying" || value === "textbookRetrying") {
    event = "AUTO_RETRY";
    to = advanceFlow(materialProcessing, saved, { type: "AUTO_RETRY" });
  } else if (WORKING.has(value)) {
    event = "AUTO_RETRY";
    // Break the step with a retry left, so the machine goes to its pause; then end the pause.
    const fresh = { ...saved, context: { ...saved.context, autoRetries: 0 } };
    const paused = advanceFlow(materialProcessing, fresh, { type: "PROCESSING_BROKE" });
    to = advanceFlow(materialProcessing, paused.snapshot, { type: "AUTO_RETRY" });
    (to.snapshot.context as MaterialProcessingContext).autoRetries = saved.context.autoRetries;
  } else {
    throw new Error(`Processing of ${materialId} cannot resume from ${value}`);
  }
  if (retried && to.snapshot.value === value)
    throw new Error(`Processing of ${materialId} stays in ${value}`);
  await moveFlow(env, materialId, saved, to, event);
  return to;
}

/**
 * The new run could not start: the Material fails with the reason of the restart, and the saved
 * flow waits for «Повторить» (which starts a run again). Once the Digest is shown, only the
 * Textbook edit is lost and the Material stays readable.
 */
async function failAfterRestart(env: Env, materialId: string): Promise<void> {
  const saved = await savedFlow(env, materialId);
  let digestShown = false;
  if (saved && WORKING.has(saved.value)) {
    // Break the step with no retry left, so the machine goes to «Ошибка».
    const working: Saved =
      saved.value === "retrying" || saved.value === "textbookRetrying"
        ? (advanceFlow(materialProcessing, saved, { type: "AUTO_RETRY" }).snapshot as Saved)
        : saved;
    const exhausted = {
      ...working,
      context: { ...working.context, autoRetries: MAX_AUTO_RETRIES },
    };
    const to = advanceFlow(materialProcessing, exhausted, { type: "PROCESSING_BROKE" });
    await moveFlow(env, materialId, saved, to, "PROCESSING_BROKE");
    digestShown = to.snapshot.value === "textbookFailed";
  }
  const d = drizzle(env.DB);
  await d
    .update(material)
    .set(
      digestShown
        ? { textbookStatus: "failed" }
        : { status: "failed", errorReason: RESTART_INTERRUPTED, textbookStatus: null },
    )
    .where(eq(material.id, materialId));
  await postMessages(
    env,
    materialId,
    "restart-failed",
    digestShown
      ? [{ kind: "Учебник не дополнен" }]
      : [{ kind: "Ошибка материала", reason: RESTART_INTERRUPTED }],
  );
  // Never leave the Textbook queue blocked by a run that is gone.
  try {
    await finishTextbookEdit(env, materialId);
  } catch (error) {
    console.error("Could not give the Textbook turn on after a restart", materialId, error);
  }
}

/**
 * Looks once for Materials whose Processing was working when the app stopped. Each one that has
 * no live run gets its dead run ended and a new run that goes on from the saved flow, silently.
 * A Material whose new run cannot start fails with the reason of the restart. A run that works
 * is left as it is. One Material's trouble does not stop the others.
 */
export async function recoverProcessing(env: Env): Promise<void> {
  const rows = await drizzle(env.DB)
    .select({
      id: material.id,
      snapshot: materialFlow.snapshot,
      version: materialFlow.machineVersion,
    })
    .from(material)
    .innerJoin(materialFlow, eq(materialFlow.materialId, material.id))
    // The Textbook edit goes on after the Digest is shown: the Material is «digestReady» then.
    .where(or(eq(material.status, "processing"), eq(material.textbookStatus, "pending")));
  for (const row of rows) {
    if (row.version !== MATERIAL_PROCESSING_VERSION) continue;
    if (!WORKING.has((JSON.parse(row.snapshot) as Saved).value)) continue;
    try {
      if (await runIsAlive(env, row.id)) continue;
      await endRun(env, row.id);
      try {
        await startResumedRun(env, row.id);
      } catch (error) {
        console.error("Could not start Processing again after a restart", row.id, error);
        await failAfterRestart(env, row.id);
      }
    } catch (error) {
      console.error("Could not recover Processing after a restart", row.id, error);
    }
  }
}
