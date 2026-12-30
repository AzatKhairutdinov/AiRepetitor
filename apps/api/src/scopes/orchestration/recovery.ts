// After an app restart the Workflow runs that were working are dead, and their Materials hang.
// The app looks for them: every Material whose run will not do the work it still has to do gets
// a new run that goes on from its saved flow, or from the beginning when none is saved (ADR 0004).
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
import { and, eq, inArray, max, or, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import {
  checkReport,
  flowTransition,
  material,
  materialFlow,
  modelCall,
  profile,
} from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { waitsForTextbook } from "../../shared/textbookTurn.ts";
import { FAILURE_REASON, RESTART_INTERRUPTED, WORDS_NOT_TAKEN } from "../../shared/reasons.ts";
import { postMessages } from "../chat/index.ts";
import { saveMaterialFlow } from "../observability/index.ts";
import { jobProgress, reconcileSources, sourcesToRetry } from "../extraction/index.ts";
import { redoFactsOf } from "../../shared/redo.ts";
import { classLessonOf } from "./classLesson.ts";
import { finishProcessing, finishRedo } from "./finish.ts";
import { finishTextbookEdit, takeTextbookTurn } from "./queue.ts";
import { failRedo } from "./redo.ts";
import { endRun, runStatus, runStatusEnded, startFirstRun, startResumedRun } from "./runs.ts";
import { throttledLook } from "./throttle.ts";

type Saved = PersistedFlow<MaterialProcessingContext>;

/** The pauses before an automatic retry. */
const PAUSED = new Set(["retrying", "textbookRetrying", "wordsRetrying", "copyingRetrying"]);

/** The states of the copies that a given class lesson makes for its learners. */
const COPYING = new Set(["copying", "copyingRetrying", "copyingFailed"]);

/** The working states after the Digest is written: the words, the edit and class copies are left. */
const EDITING = new Set([
  "words",
  "wordsRetrying",
  "textbook",
  "textbookRetrying",
  "wordsAgain",
  "wordsSaving",
  "copying",
  "copyingRetrying",
]);

/** States whose run a restart kills: a step or a pause is going on. */
const WORKING = new Set(["extracting", "relevance", "digest", "retrying", ...EDITING]);

/** Those of them where a run may wait for its turn of the Textbook queue. */
const IN_TURN = new Set(["textbook", "textbookRetrying", "wordsSaving"]);

/** States that no run leaves by itself: an edit still pending there has nothing to drive it. */
const EDIT_OVER = new Set(["textbookFailed", "wordsFailed", "copyingFailed", "done"]);

/** A run at long work with no progress for this long is ended, whatever the engine says. */
const STALL_MINUTES = 30;

/**
 * A quick step that is owed (a pending edit that nothing drives, a file read that the run did not
 * take) is picked up after this long with no progress.
 */
const UNDRIVEN_MINUTES = 5;

/**
 * The Materials in «processing» with no saved flow at the last look. A run saves its flow in its
 * first steps, so one that has none at the next look too was stopped before that.
 */
let unsaved = new Set<string>();

/** A Material that recovery looks at, with what tells whether its run still has work to do. */
interface Looked {
  id: string;
  status: string;
  textbookStatus: string | null;
  textbookQueuedAt: Date | null;
  /** «Сделать заново» of the Material; null when none. */
  redoState: string | null;
  /** The Material that holds the Textbook queue of this one's Profile. */
  activeMaterialId: string | null;
  /** Null before the first saved step of its Processing. */
  flow: { snapshot: string; version: number; updatedAt: Date } | null;
}

/**
 * The time of the Material's last progress: the newest of the last change of its flow, its last
 * transition, its place in the Textbook queue, its last model call and its last check report. The
 * Digest and the Textbook edit are child flows: their work shows only in the last three.
 */
async function lastProgress(env: Env, row: Looked): Promise<number> {
  const d = drizzle(env.DB);
  const [[transition], [call], [report]] = await Promise.all([
    d
      .select({ at: max(flowTransition.at) })
      .from(flowTransition)
      .where(eq(flowTransition.materialId, row.id)),
    d
      .select({ at: max(modelCall.createdAt) })
      .from(modelCall)
      .where(eq(modelCall.materialId, row.id)),
    d
      .select({ at: max(checkReport.createdAt) })
      .from(checkReport)
      .where(eq(checkReport.materialId, row.id)),
  ]);
  const marks = [row.flow?.updatedAt, row.textbookQueuedAt, transition?.at, call?.at, report?.at];
  return Math.max(...marks.map((at) => at?.getTime() ?? 0));
}

const minutesSince = (at: number) => Math.floor((Date.now() - at) / 60_000);

/**
 * A redo of a given class lesson whose new lesson is in place: the copies for the learners may be
 * left, and only its flow makes them.
 */
const copiesLeft = (redoState: string | null, saved: Saved | null) =>
  redoState === "swapped" && saved?.context.classLesson === "given";

/**
 * Whether the reading of the awaited Source is over or lost and the run did not go on. A file that
 * is queued or being read may take hours with no progress mark, so it never ends a run. A result is
 * left to the run for 5 minutes after the job ended and after the flow last moved. A missing job is
 * queued by a new run, after 5 quiet minutes.
 */
async function readingNotTaken(
  env: Env,
  row: Looked,
  sourceId: string | undefined,
): Promise<boolean> {
  if (sourceId === undefined) return false;
  const reading = await jobProgress(env, sourceId);
  if (reading === "unfinished") return false;
  if (reading === "missing") return minutesSince(await lastProgress(env, row)) >= UNDRIVEN_MINUTES;
  const [ended] = await drizzle(env.DB)
    .select({
      at: max(flowTransition.at),
      // The database stamps the transition, so its clock tells the age.
      now: sql<number>`cast(unixepoch('subsecond') * 1000 as integer)`,
    })
    .from(flowTransition)
    .where(and(eq(flowTransition.materialId, row.id), eq(flowTransition.sourceId, sourceId)));
  const since = Math.max(row.flow?.updatedAt.getTime() ?? 0, ended?.at?.getTime() ?? 0);
  return ended !== undefined && ended.now - since >= UNDRIVEN_MINUTES * 60_000;
}

/**
 * Whether the Material's run will not do the work it still has to do. `saved` is its saved flow,
 * null for a flow of an older machine.
 *
 * - A pending edit whose flow is over: nothing drives it, after 5 quiet minutes. The same for a redo
 *   that is not over, and for a redo whose new lesson is in place and still not said.
 * - That last one of a given class lesson goes by the state of its flow, since copies are left.
 *   Where the copies wait for «Повторить», it is not stuck.
 * - A «Повторить» of a redo that no run took, after 5 quiet minutes.
 * - «noLanguage» in «processing»: «Всё равно разобрать» queued the Material and no run took it, or
 *   the restart came before its status said «нет конспекта». Also after 5 quiet minutes.
 * - A working state whose run the engine says has ended: dead.
 * - The reading of the Sources: dead when the run did not take what there is to take
 *   (`readingNotTaken`).
 * - An edit that waits for its turn may record no progress for days, so the engine's status is its
 *   only signal.
 * - Every other working state, and a flow of an older machine, is long work. The engine may call a
 *   run alive that nobody drives, so it is also dead with no progress since the app start, or for
 *   30 minutes.
 */
async function isStuck(env: Env, row: Looked, saved: Saved | null): Promise<boolean> {
  const value = saved?.value;
  const redoRuns = row.redoState === "running" || row.redoState === "editing";
  const copies = copiesLeft(row.redoState, saved);
  if ((row.redoState === "swapped" && !copies) || (value === "failed" && (redoRuns || copies)))
    return minutesSince(await lastProgress(env, row)) >= UNDRIVEN_MINUTES;
  if (value !== undefined && EDIT_OVER.has(value))
    return (
      (row.textbookStatus === "pending" ||
        redoRuns ||
        // A «failed» one waits for «Повторить».
        (copies && row.textbookStatus !== "failed")) &&
      minutesSince(await lastProgress(env, row)) >= UNDRIVEN_MINUTES
    );
  if (value === "noLanguage")
    return (
      row.status === "processing" && minutesSince(await lastProgress(env, row)) >= UNDRIVEN_MINUTES
    );
  if (value !== undefined && !WORKING.has(value)) return false;
  const status = await runStatus(env, row.id);
  if (runStatusEnded(status)) return true;
  if (saved?.value === "extracting") return readingNotTaken(env, row, saved.context.awaiting[0]);
  const waitsForTurn =
    value !== undefined &&
    IN_TURN.has(value) &&
    row.status === "digestReady" &&
    row.activeMaterialId !== row.id;
  if (waitsForTurn) return false;
  const last = await lastProgress(env, row);
  const idle = minutesSince(last);
  const startedAt = Number(env.APP_STARTED_AT ?? 0) * 1000;
  if (last >= startedAt && idle < STALL_MINUTES) return false;
  console.warn("Ending a run that looks alive but made no progress", {
    materialId: row.id,
    status,
    idleMinutes: idle,
  });
  return true;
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

/** Whether the Learner pressed «Всё равно разобрать» for the Material. */
async function isForced(env: Env, materialId: string): Promise<boolean> {
  const [row] = await drizzle(env.DB)
    .select({ forced: material.forced })
    .from(material)
    .where(eq(material.id, materialId));
  return row?.forced ?? false;
}

/**
 * The saved flow of an older machine, upgraded to this one: a Material may wait in «noLanguage»
 * over a release, and the Learner presses «Всё равно разобрать» after it.
 */
async function upgradeOlder(env: Env, materialId: string): Promise<Saved> {
  const [flow] = await drizzle(env.DB)
    .select({ version: materialFlow.machineVersion })
    .from(materialFlow)
    .where(eq(materialFlow.materialId, materialId));
  if (!flow) throw new Error(`Material ${materialId} has no saved Processing to resume`);
  return upgradeFlow(env, materialId, flow.version);
}

/**
 * The step a new run goes on from, and the saved flow moved to it. A step that was working is
 * entered again, as after the pause of an automatic retry, with no pause. A restart is not a
 * failure of the step, so it leaves the count of automatic retries as it was. A flow that waited
 * for «Повторить» goes on as the Learner's «Повторить» says: the new run is the one that
 * restarts it. A flow in «noLanguage» goes on after «Всё равно разобрать»; before that the new
 * run only waits again. A flow of an older machine is upgraded first. Runs inside a step: a repeat
 * starts from the same saved state.
 */
export async function resumeFlow(env: Env, materialId: string): Promise<FlowStep> {
  const current = await savedFlow(env, materialId);
  const saved = current ?? (await upgradeOlder(env, materialId));
  const { value } = saved;
  // The upgrade found nothing that was read: the new run waits for «Повторить».
  if (!current && value === "failed") return { snapshot: saved, actions: [] };
  let to: FlowStep;
  let event: string;
  const retried =
    value === "failed" ||
    value === "textbookFailed" ||
    value === "wordsFailed" ||
    value === "copyingFailed";
  if (retried) {
    event = "RETRY";
    to = advanceFlow(materialProcessing, saved, {
      type: "RETRY",
      sourceIds: await sourcesToRetry(env, materialId),
    });
  } else if (value === "noLanguage") {
    if (!(await isForced(env, materialId))) return { snapshot: saved, actions: [] };
    event = "ANALYZE_ANYWAY";
    to = advanceFlow(materialProcessing, saved, { type: "ANALYZE_ANYWAY" });
  } else if (PAUSED.has(value)) {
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

/** Breaks a working step with no retry left, so the machine goes to where it waits for «Повторить». */
async function breakForGood(env: Env, materialId: string, saved: Saved): Promise<void> {
  const working: Saved = PAUSED.has(saved.value)
    ? (advanceFlow(materialProcessing, saved, { type: "AUTO_RETRY" }).snapshot as Saved)
    : saved;
  const exhausted = {
    ...working,
    context: { ...working.context, autoRetries: MAX_AUTO_RETRIES },
  };
  const to = advanceFlow(materialProcessing, exhausted, { type: "PROCESSING_BROKE" });
  await moveFlow(env, materialId, saved, to, "PROCESSING_BROKE");
}

/** `failAfterRestart` of a redo: the old lesson stays, with the reason and «Повторить». */
async function failRedoAfterRestart(
  env: Env,
  materialId: string,
  saved: Saved | null,
): Promise<void> {
  if (saved && WORKING.has(saved.value)) await breakForGood(env, materialId, saved);
  await postMessages(env, materialId, `restart-failed-${crypto.randomUUID()}`, [
    { kind: "Ошибка материала", reason: RESTART_INTERRUPTED },
  ]);
  await failRedo(env, materialId, RESTART_INTERRUPTED);
}

/**
 * The new run could not start. When only the Textbook edit was left, the edit fails and the
 * Material stays readable; when the edit is in and only words of the lesson are left, those fail.
 * Otherwise the Material fails with the reason of the restart. Either way
 * «Повторить» starts a run again: from the saved flow, or from the beginning when none is saved.
 * A Material in «noLanguage» with no press of «Всё равно разобрать» has nothing that failed: it
 * only gets that status. A redo fails on its own, apart from the Material (`failRedoAfterRestart`);
 * once its new lesson is in place, the copies for the class fail as an edit does.
 */
async function failAfterRestart(env: Env, materialId: string): Promise<void> {
  let saved = await savedFlow(env, materialId);
  const [{ redoState } = { redoState: null }] = await drizzle(env.DB)
    .select({ redoState: material.redoState })
    .from(material)
    .where(eq(material.id, materialId));
  if (redoState && !(copiesLeft(redoState, saved) && COPYING.has(saved!.value)))
    return failRedoAfterRestart(env, materialId, saved);
  if (saved?.value === "noLanguage") {
    if (!(await isForced(env, materialId))) {
      await drizzle(env.DB)
        .update(material)
        .set({ status: "noLanguage", errorReason: null, textbookStatus: null })
        .where(eq(material.id, materialId));
      await finishTextbookEdit(env, materialId);
      return;
    }
    // The analysis was asked for: it fails as the Digest does, so «Повторить» goes on in it.
    const to = advanceFlow(materialProcessing, saved, { type: "ANALYZE_ANYWAY" });
    await moveFlow(env, materialId, saved, to, "ANALYZE_ANYWAY");
    saved = to.snapshot as Saved;
  }
  // A class lesson whose copies are left fails as its edit does, so «Повторить» makes them.
  const wordsLost = saved?.context.textbook === "done" && !COPYING.has(saved.value);
  const editLost =
    !!saved &&
    (EDITING.has(saved.value) ||
      saved.value === "textbookFailed" ||
      saved.value === "copyingFailed");
  // The word step before the edit stays where it is: «Повторить» runs it, then the edit.
  const beforeEdit = !wordsLost && (saved?.value === "words" || saved?.value === "wordsRetrying");
  if (saved && WORKING.has(saved.value) && !beforeEdit) await breakForGood(env, materialId, saved);
  const d = drizzle(env.DB);
  await d
    .update(material)
    .set(
      wordsLost
        ? { textbookStatus: "done", wordsError: WORDS_NOT_TAKEN }
        : editLost
          ? {
              // The restart may have come before the run showed the Digest.
              status: "digestReady",
              errorReason: null,
              processedAt: sql`coalesce(${material.processedAt}, ${Date.now()})`,
              textbookStatus: "failed",
            }
          : { status: "failed", errorReason: RESTART_INTERRUPTED, textbookStatus: null },
    )
    .where(eq(material.id, materialId));
  // An id of its own each time: the line is said again when «Повторить» meets the same trouble.
  await postMessages(env, materialId, `restart-failed-${crypto.randomUUID()}`, [
    wordsLost
      ? { kind: "Слова не взяты", reason: WORDS_NOT_TAKEN }
      : editLost
        ? { kind: "Учебник не дополнен" }
        : { kind: "Ошибка материала", reason: RESTART_INTERRUPTED },
  ]);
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
    .select({
      status: material.status,
      forced: material.forced,
      redoState: material.redoState,
      redoFacts: material.redoFacts,
    })
    .from(material)
    .where(eq(material.id, materialId));
  if (!row) throw new Error(`Material ${materialId} not found`);
  const redo = row.redoState ? redoFactsOf(row) : null;
  const to = rebuildProcessing({
    ...(await reconcileSources(env, materialId)),
    // A redo shows nothing new until all of it worked.
    digestShown: !redo && row.status === "digestReady",
    forced: row.forced,
    classLesson: await classLessonOf(env, materialId),
    ...(redo ? { redo: { readBefore: redo.readBefore, fullBefore: redo.fullBefore } } : {}),
  });
  const noneRead = to.value === "failed";
  const { failure } = to.context as MaterialProcessingContext;
  const reason = FAILURE_REASON[failure ?? "noSourceRead"];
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
              .set(
                redo
                  ? { redoState: "failed", redoReason: reason }
                  : { status: "failed", errorReason: reason, textbookStatus: null },
              )
              .where(eq(material.id, materialId)),
          ],
        }
      : {}),
  });
  if (noneRead) {
    await postMessages(env, materialId, "upgrade-failed", [{ kind: "Ошибка материала", reason }]);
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
 * Gives the Textbook turn in every Profile with a pending edit, so a hand-over that a restart cut
 * is made. A Profile whose turn is taken stays as it is.
 */
async function giveTextbookTurns(env: Env): Promise<void> {
  const rows = await drizzle(env.DB)
    .selectDistinct({ profileId: material.profileId })
    .from(material)
    .where(waitsForTextbook());
  for (const { profileId } of rows) {
    try {
      await takeTextbookTurn(env, profileId);
    } catch (error) {
      console.error("Could not give the Textbook turn after a restart", profileId, error);
    }
  }
}

/**
 * Ends the Material's run and starts a new one with `start`. A Material whose new run cannot start
 * fails (`failAfterRestart`).
 */
async function replaceRun(
  env: Env,
  materialId: string,
  start: (env: Env, materialId: string) => Promise<unknown>,
): Promise<void> {
  await endRun(env, materialId);
  try {
    await start(env, materialId);
  } catch (error) {
    console.error("Could not start Processing again after a restart", materialId, error);
    await failAfterRestart(env, materialId);
  }
}

/**
 * Looks once for Materials whose Processing or Textbook edit is not over. Each one whose run will
 * not finish it (`isStuck`) gets that run ended and a new run that goes on from the saved flow,
 * silently. A flow that is done with its edit still pending only misses the last write, which is
 * made with no new run.
 * A Material whose saved flow is of an older machine is upgraded first (`upgradeFlow`).
 * A Material in «processing» with no saved flow at two looks in a row starts from the beginning.
 * A Material whose new run cannot start fails (`failAfterRestart`). A run that works is left as it
 * is. One Material's trouble does not stop the others. At the end the Textbook queues move on.
 */
export async function recoverProcessing(env: Env): Promise<void> {
  const rows = await drizzle(env.DB)
    .select({
      id: material.id,
      status: material.status,
      textbookStatus: material.textbookStatus,
      textbookQueuedAt: material.textbookQueuedAt,
      redoState: material.redoState,
      activeMaterialId: profile.activeMaterialId,
      flow: {
        snapshot: materialFlow.snapshot,
        version: materialFlow.machineVersion,
        updatedAt: materialFlow.updatedAt,
      },
    })
    .from(material)
    .leftJoin(materialFlow, eq(materialFlow.materialId, material.id))
    .innerJoin(profile, eq(profile.id, material.profileId))
    // The Textbook edit goes on after the Digest is shown, and a redo runs on a shown lesson: the
    // Material is «digestReady» then. A failed redo waits for «Повторить».
    .where(
      or(
        eq(material.status, "processing"),
        eq(material.textbookStatus, "pending"),
        inArray(material.redoState, ["running", "editing", "swapped"]),
      ),
    );
  const unsavedNow = new Set<string>();
  for (const row of rows) {
    const { flow } = row;
    try {
      if (!flow) {
        // A queued Material has no run yet.
        if (row.status !== "processing" && row.redoState !== "running") continue;
        if (unsaved.has(row.id)) await replaceRun(env, row.id, startFirstRun);
        else unsavedNow.add(row.id);
        continue;
      }
      // A flow of an older machine has states we do not know: its snapshot is not read.
      const older = flow.version !== MATERIAL_PROCESSING_VERSION;
      const saved = older ? null : (JSON.parse(flow.snapshot) as Saved);
      if (!(await isStuck(env, row, saved))) continue;
      // A given class lesson has copies to make after the swap, which only a run does.
      if (row.redoState === "swapped" && !copiesLeft(row.redoState, saved)) {
        await endRun(env, row.id);
        await finishRedo(env, row.id);
        continue;
      }
      if (saved?.value === "done") {
        await endRun(env, row.id);
        await finishProcessing(env, row.id, saved);
        continue;
      }
      if (older) {
        const upgraded = await upgradeFlow(env, row.id, flow.version);
        if (upgraded.value === "failed") {
          await endRun(env, row.id);
          continue;
        }
      }
      await replaceRun(env, row.id, startResumedRun);
    } catch (error) {
      console.error("Could not recover Processing after a restart", row.id, error);
    }
  }
  unsaved = unsavedNow;
  await giveTextbookTurns(env);
}

/**
 * The look for Processing to resume. A run that stopped just before a restart looks recent at the
 * first look, so later requests look again.
 */
export const lookForProcessingToResume = throttledLook(
  recoverProcessing,
  "Could not look for Processing to resume",
);
