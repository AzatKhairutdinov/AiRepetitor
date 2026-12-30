// «Сделать заново»: a finished lesson is read and written again. This starts a redo, or continues
// one that failed; the old content stays until the whole redo worked.
import {
  RETRY_EVENT_TYPE,
  type MaterialProcessingContext,
  advanceFlow,
  materialProcessing,
} from "@airepetitor/flows";
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
import { material, materialFlow, source } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { instanceId, processingInstance } from "../../shared/instanceId.ts";
import {
  CLASS_NOTEBOOK_LESSONS,
  LESSON_REDO_CLOSED,
  NOTEBOOK_READ_ONLY,
  PROCESSING_BROKE,
  REDO_ORIGINAL_GONE,
} from "../../shared/reasons.ts";
import type { RedoFacts } from "../../shared/redo.ts";
import { objectStoreFor } from "../../shared/storage.ts";
import { endRun, runIsAlive, startFirstRun, startResumedRun } from "../orchestration/index.ts";
import { classLessonsClosed } from "../textbook/index.ts";
import {
  type RetryResult,
  currentMaterial,
  isReadOnly,
  learnsIn,
  ownedMaterial,
  storedDigest,
  waitingFlow,
} from "./materials.ts";

type MaterialRow = typeof material.$inferSelect;

const NOT_FINISHED = "Сделать заново можно, только когда Конспект и Учебник готовы";
const NOT_STARTED = "Не получилось запустить, попробуйте ещё раз";

/**
 * «Сделать заново» for the caller's own lesson; on a failed redo, its «Повторить». While a redo
 * runs, a second call changes nothing. That the caller is of the Team is checked before.
 */
export async function redoMaterial(
  env: Env,
  userId: string,
  materialId: string,
): Promise<RetryResult> {
  const d = drizzle(env.DB);
  const row = await ownedMaterial(d, userId, materialId);
  if (!row) return { ok: false, error: "notFound" };
  if (await isReadOnly(d, row.profileId)) {
    return { ok: false, error: "conflict", message: NOTEBOOK_READ_ONLY };
  }
  if (await learnsIn(d, userId, row.profileId)) {
    return { ok: false, error: "conflict", message: CLASS_NOTEBOOK_LESSONS };
  }
  // A closed class lesson causes no call of a model.
  if ((await classLessonsClosed(env, row.profileId))([row.id])) {
    return { ok: false, error: "conflict", message: LESSON_REDO_CLOSED };
  }
  if (row.redoState === "failed") return continueRedo(env, d, row);
  if (row.redoState) return currentMaterial(d, row.id);
  return startRedo(env, d, row);
}

/**
 * The saved flow of the old lesson goes, and a run from the beginning starts: it sends the files
 * back to be read.
 */
async function startRedo(env: Env, d: DrizzleD1Database, row: MaterialRow): Promise<RetryResult> {
  const digest = await storedDigest(env, row.id);
  const finished =
    row.status === "digestReady" && (row.textbookStatus ?? "done") === "done" && digest;
  if (!finished) return { ok: false, error: "conflict", message: NOT_FINISHED };

  const sources = await d.select().from(source).where(eq(source.materialId, row.id));
  const store = objectStoreFor(env);
  for (const s of sources) {
    if (s.originalDeletedAt || !(await store.head(s.originalKey))) {
      return { ok: false, error: "conflict", message: REDO_ORIGINAL_GONE };
    }
  }

  const facts: RedoFacts = {
    id: crypto.randomUUID(),
    readBefore: sources.filter((s) => s.status === "extracted").map((s) => s.id),
    // A retelling has no edit of the Textbook and no examples.
    fullBefore: row.textbookStatus === "done" || digest.blocks.some((b) => b.examples.length > 0),
  };
  const idle = and(
    eq(material.id, row.id),
    eq(material.status, "digestReady"),
    isNull(material.redoState),
    or(isNull(material.textbookStatus), eq(material.textbookStatus, "done")),
  );
  const [, started] = await d.batch([
    d
      .delete(materialFlow)
      .where(
        inArray(materialFlow.materialId, d.select({ id: material.id }).from(material).where(idle)),
      ),
    d
      .update(material)
      .set({
        redoState: "running",
        redoFacts: JSON.stringify(facts),
        redoReason: null,
        redoDigest: null,
        // The redo takes the words again; the old flow that could is gone.
        wordsError: null,
        // An old lesson may store no id for the run it had. A Workflow id cannot be used twice,
        // so the redo must get a new one.
        processingRunId: row.processingRunId ?? instanceId(row.id),
      })
      .where(idle)
      .returning({ id: material.id }),
  ]);
  // Another call started it first.
  if (started.length !== 1) return currentMaterial(d, row.id);
  return wakeRedo(env, d, row.id, PROCESSING_BROKE, async () => {
    // A run of the old lesson may still wait for «Повторить» of its words.
    await endRun(env, row.id);
    await startFirstRun(env, row.id);
  });
}

/**
 * «Повторить» of a failed redo: it goes on from the failed step, as «Повторить» of Processing does.
 * The waiting run is woken; one that is gone starts again from the saved flow.
 */
async function continueRedo(
  env: Env,
  d: DrizzleD1Database,
  row: MaterialRow,
): Promise<RetryResult> {
  const waiting = await waitingFlow(d, row);
  const next = waiting && advanceFlow(materialProcessing, waiting, { type: "RETRY" }).snapshot;
  const reread =
    next?.value === "extracting" ? (next.context as MaterialProcessingContext).awaiting : [];

  const failed = and(eq(material.id, row.id), eq(material.redoState, "failed"));
  const stillFailed = d.select({ id: material.id }).from(material).where(failed);
  const [, , , taken] = await d.batch([
    d
      .update(source)
      .set({ status: "queued", errorReason: null })
      .where(
        and(
          inArray(source.id, reread),
          eq(source.status, "failed"),
          inArray(source.materialId, stillFailed),
        ),
      ),
    // The check of the files runs again: its old marks go.
    d
      .update(source)
      .set({ relevance: null })
      .where(
        and(
          inArray(source.materialId, stillFailed),
          inArray(source.relevance, next?.value === "relevance" ? ["skipped"] : []),
        ),
      ),
    // The press is progress: after a long wait it must not look quiet to restart recovery.
    d
      .update(materialFlow)
      .set({ updatedAt: new Date() })
      .where(inArray(materialFlow.materialId, stillFailed)),
    d
      .update(material)
      .set({ redoState: "running", redoReason: null })
      .where(failed)
      .returning({ id: material.id }),
  ]);
  if (taken.length !== 1) return currentMaterial(d, row.id);
  return wakeRedo(env, d, row.id, row.redoReason ?? PROCESSING_BROKE, async () => {
    const alive = await runIsAlive(env, row.id);
    if (alive && waiting) {
      await (
        await processingInstance(env, row.id)
      ).sendEvent({ type: RETRY_EVENT_TYPE, payload: {} });
      return;
    }
    if (alive) await endRun(env, row.id);
    const [flow] = await d
      .select({ materialId: materialFlow.materialId })
      .from(materialFlow)
      .where(eq(materialFlow.materialId, row.id));
    await (flow ? startResumedRun : startFirstRun)(env, row.id);
  });
}

/** Runs `wake`; when it fails, the redo shows `reason` again, with «Повторить». */
async function wakeRedo(
  env: Env,
  d: DrizzleD1Database,
  materialId: string,
  reason: string,
  wake: () => Promise<void>,
): Promise<RetryResult> {
  try {
    await wake();
  } catch (error) {
    await d
      .update(material)
      .set({ redoState: "failed", redoReason: reason })
      .where(and(eq(material.id, materialId), eq(material.redoState, "running")));
    console.error("Could not start the redo", materialId, error);
    return { ok: false, error: "conflict", message: NOT_STARTED };
  }
  return currentMaterial(d, materialId);
}
