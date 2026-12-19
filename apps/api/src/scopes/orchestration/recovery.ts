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
  rebuildProcessing,
} from "@airepetitor/flows";
import { eq, max, or } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { checkReport, material, materialFlow, modelCall } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { revisionRounds } from "../../shared/models/roles.ts";
import { FAILURE_REASON, RESTART_INTERRUPTED } from "../../shared/reasons.ts";
import { postMessages } from "../chat/index.ts";
import { saveMaterialFlow } from "../observability/index.ts";
import { reconcileSources, sourcesToRetry } from "../extraction/index.ts";
import { finishTextbookEdit } from "./queue.ts";
import { endRun, runStatus, runStatusEnded, startResumedRun } from "./runs.ts";

type Saved = PersistedFlow<MaterialProcessingContext>;

/** States whose run a restart kills: a step or a pause is going on. */
const WORKING = new Set(["extracting", "digest", "retrying", "textbook", "textbookRetrying"]);

/**
 * States whose run is also judged by progress, since the engine may call a run alive that nobody
 * drives. Extraction and the Textbook wait for days with no marker: the engine's status stays
 * their only signal.
 */
const STALL_CHECKED = new Set(["digest", "retrying"]);

/** A run in a checked state with no progress for this long is ended, whatever the engine says. */
const STALL_MINUTES = 30;

/** A request starts a new look at most this often. */
const LOOK_EVERY_MS = 5 * 60 * 1000;

/**
 * Minutes since the Material's last progress: the newest of the last change of its flow, its last
 * model call and its last check report. The Digest is a child flow, so only the last two show
 * its work.
 */
async function idleMinutes(env: Env, materialId: string, flowAt: Date, now: number) {
  const d = drizzle(env.DB);
  const [[call], [report]] = await Promise.all([
    d
      .select({ at: max(modelCall.createdAt) })
      .from(modelCall)
      .where(eq(modelCall.materialId, materialId)),
    d
      .select({ at: max(checkReport.createdAt) })
      .from(checkReport)
      .where(eq(checkReport.materialId, materialId)),
  ]);
  const last = Math.max(flowAt.getTime(), call?.at?.getTime() ?? 0, report?.at?.getTime() ?? 0);
  return Math.floor((now - last) / 60_000);
}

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
 * The Material's saved flow is of an older machine, whose states are not read (ADR 0004). The flow
 * is built anew from the facts of D1 and storage and saved as the current version; its first
 * transition says which version it came from, with no old state to leave. When no Source was
 * read, the Material fails here with the reason, and no run is to start: «Повторить» does it.
 */
async function upgradeFlow(env: Env, materialId: string, version: number): Promise<Saved> {
  const d = drizzle(env.DB);
  const [row] = await d
    .select({ status: material.status })
    .from(material)
    .where(eq(material.id, materialId));
  if (!row) throw new Error(`Material ${materialId} not found`);
  const to = rebuildProcessing({
    ...(await reconcileSources(env, materialId)),
    digestShown: row.status === "digestReady",
    revisionRounds: revisionRounds(env),
  });
  const noneRead = to.value === "failed";
  await saveMaterialFlow(env, {
    machine: materialProcessing,
    machineVersion: MATERIAL_PROCESSING_VERSION,
    materialId,
    from: null,
    to,
    event: `UPGRADED_FROM_V${version}`,
    // The flow and the Material change together: a flow in «Ошибка» with the Material still
    // working would never be looked at again.
    ...(noneRead
      ? {
          alongside: [
            d
              .update(material)
              .set({
                status: "failed",
                errorReason: FAILURE_REASON.noSourceRead,
                textbookStatus: null,
              })
              .where(eq(material.id, materialId)),
          ],
        }
      : {}),
  });
  if (noneRead) {
    await postMessages(env, materialId, "upgrade-failed", [
      { kind: "Ошибка материала", reason: FAILURE_REASON.noSourceRead },
    ]);
    // Never leave the Textbook queue blocked by a Material that went to «Ошибка».
    try {
      await finishTextbookEdit(env, materialId);
    } catch (error) {
      console.error("Could not give the Textbook turn on after an upgrade", materialId, error);
    }
  }
  return to;
}

/**
 * Looks once for Materials whose Processing was working when the app stopped. Each one that has
 * no live run (a run in the Digest or an automatic retry also counts as dead after 30 minutes
 * with no progress, whatever the engine says) gets its dead run ended and a new run that goes on from the saved flow, silently.
 * A Material whose saved flow is of an older machine is upgraded first, after the same test, which
 * for it always includes the 30 minutes (`upgradeFlow`).
 * A Material whose new run cannot start fails with the reason of the restart. A run that works
 * is left as it is. One Material's trouble does not stop the others.
 */
export async function recoverProcessing(env: Env): Promise<void> {
  const rows = await drizzle(env.DB)
    .select({
      id: material.id,
      snapshot: materialFlow.snapshot,
      version: materialFlow.machineVersion,
      flowAt: materialFlow.updatedAt,
    })
    .from(material)
    .innerJoin(materialFlow, eq(materialFlow.materialId, material.id))
    // The Textbook edit goes on after the Digest is shown: the Material is «digestReady» then.
    .where(or(eq(material.status, "processing"), eq(material.textbookStatus, "pending")));
  for (const row of rows) {
    // A flow of an older machine has states we do not know: it is always judged by progress.
    const older = row.version !== MATERIAL_PROCESSING_VERSION;
    const value = older ? undefined : (JSON.parse(row.snapshot) as Saved).value;
    if (value !== undefined && !WORKING.has(value)) continue;
    try {
      const status = await runStatus(env, row.id);
      if (!runStatusEnded(status)) {
        // The engine calls the run alive. In a checked state, a run with no progress is dead too.
        if (value !== undefined && !STALL_CHECKED.has(value)) continue;
        const idle = await idleMinutes(env, row.id, row.flowAt, Date.now());
        if (idle < STALL_MINUTES) continue;
        console.warn("Ending a run that looks alive but made no progress", {
          materialId: row.id,
          status,
          idleMinutes: idle,
        });
      }
      if (older) {
        const upgraded = await upgradeFlow(env, row.id, row.version);
        if (upgraded.value === "failed") {
          await endRun(env, row.id);
          continue;
        }
      }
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

let lastLook: number | null = null;
let looking: Promise<void> | null = null;

/**
 * The look that the first request after a start begins, and later a request every 5 minutes at
 * most: a run that stopped just before a restart looks recent at the first look. Workers have no
 * timer or start hook. Returns the look that began, or null when none did. A look that failed is
 * made again by the next request.
 */
export function lookForProcessingToResume(env: Env, now = Date.now()): Promise<void> | null {
  if (looking) return null;
  // A clock that went back counts as a new time.
  if (lastLook !== null && now >= lastLook && now - lastLook < LOOK_EVERY_MS) return null;
  lastLook = now;
  const started: Promise<void> = recoverProcessing(env)
    .catch((error) => {
      console.error("Could not look for Processing to resume", error);
      lastLook = null;
    })
    .finally(() => {
      looking = null;
    });
  looking = started;
  return started;
}
