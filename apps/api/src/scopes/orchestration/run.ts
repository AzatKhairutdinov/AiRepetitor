// The Workflow is a thin executor: it asks a pure machine what to do next and runs each action
// as its own durable step. No business branches live here (ADR 0004).
import {
  type FlowMachine,
  type FlowStep,
  MATERIAL_PROCESSING_VERSION,
  type MaterialDigestContext,
  type MaterialProcessingContext,
  type PersistedFlow,
  RETRY_EVENT_TYPE,
  TEXTBOOK_TURN_EVENT_TYPE,
  type TextbookEditContext,
  advanceFlow,
  AUTO_RETRY_MINUTES,
  awaitedEvent,
  isFinal,
  materialDigest,
  materialProcessing,
  startFlow,
  stopsHere,
  textbookEdit,
} from "@airepetitor/flows";
import type { WorkflowStep } from "cloudflare:workers";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { material, materialFlow } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { fixCurrentEdition, repinMissingFiles } from "../playbook/index.ts";
import { logTransition, saveMaterialFlow } from "../observability/index.ts";
import { confirmSourceDone, enqueueExtraction, sourcesToRetry } from "../extraction/index.ts";
import { finishProcessing } from "./finish.ts";
import { resumeFlow } from "./recovery.ts";
import { failRedo, queueRedoEdit, redoResumed, startOfRun } from "./redo.ts";
import {
  changeAndTakeTurn,
  finishTextbookEdit,
  isResumed,
  takeTextbookTurn,
  textbookResumed,
  textbookTurnOf,
} from "./queue.ts";
import { FAILURE_REASON, PROCESSING_BROKE, WORDS_NOT_TAKEN } from "../../shared/reasons.ts";
import {
  chatPoster,
  digestChatEvents,
  materialChatEvents,
  postMessages,
  textbookChatEvents,
} from "../chat/index.ts";
import { revisionRounds } from "../../shared/models/roles.ts";
import { flowRunId } from "../../shared/instanceId.ts";
import {
  checkDraft,
  remarksFromReport,
  reviewDigest,
  reviseDraft,
  saveDigest,
  writeDraft,
  writeRetelling,
  judgeFiles,
} from "../digest/index.ts";
import {
  applyEditStep,
  checkEditStep,
  collectWords,
  reviewEdit,
  reviewWords,
  reviseEdit,
  saveWords,
  trimEditStep,
  writeEdit,
} from "../textbook/index.ts";
import { forgetHelpStatements } from "../workouts/index.ts";

type FlowEvent = { type: string };

/** Long enough for a laptop that is off over a long weekend: this many daily looks at D1. */
const WORKER_WAIT_DAYS = 30;

/** The longest wait Workflows allow; «Повторить» waits for as many of these as it takes. */
const LEARNER_TIMEOUT = "365 days";

/**
 * A Textbook edit waits for its turn as long as older Materials of the Profile take; once a day it
 * looks at D1 itself, so a lost turn event does not hold it.
 */
const TURN_LOOK = "1 day";

interface FlowSpec {
  machine: FlowMachine;
  /** Step-name prefix; unique per flow within the instance. */
  prefix: string;
  input: unknown;
  /**
   * Runs one action. A `step` action runs inside step.do; a `flow` action may run child flows
   * and gets a key unique to this run of the action, for its own step names.
   */
  actions: Record<
    string,
    | { step: (context: unknown) => Promise<FlowEvent | void> }
    | { flow: (context: unknown, key: string) => Promise<FlowEvent | void> }
  >;
  /** Go on from this step (already saved) instead of starting the machine. */
  resume?: FlowStep;
  /** Workflow event to wait for when no action answered, or null. */
  awaited?: (context: unknown) => string | null;
  /**
   * The awaited result as D1 has it, or null while there is none (runs inside a step). Checked
   * after each event and once a day, so a stale event is ignored and a lost one is not waited for.
   */
  confirm?: (context: unknown) => Promise<FlowEvent | null>;
  /** In a state tagged WAITS_FOR_LEARNER: waits for the Learner and returns the machine's event. */
  waitForLearner?: (state: string, context: unknown, key: string) => Promise<FlowEvent>;
  save: (from: FlowStep | null, to: FlowStep, event: string) => Promise<unknown>;
  /**
   * What to tell the Learner about a saved transition: work for its own step (`id` is the step
   * name), or null when there is nothing to say, so quiet transitions cost no step. Must not throw.
   */
  notify?: (
    from: FlowStep | null,
    to: FlowStep,
    event: FlowEvent,
  ) => ((id: string) => Promise<void>) | null;
}

/**
 * Feeds PROCESSING_BROKE to the saved «Обработка материала» and saves the transition. Null when
 * there is nothing to move: no flow saved yet, or its state does not take the event (it broke
 * while waiting in «Ошибка»), so the caller falls back to failing the Material outright.
 */
async function breakFlow(
  env: Env,
  materialId: string,
): Promise<{ from: FlowStep; to: FlowStep } | null> {
  const [row] = await drizzle(env.DB)
    .select({ snapshot: materialFlow.snapshot, version: materialFlow.machineVersion })
    .from(materialFlow)
    .where(eq(materialFlow.materialId, materialId));
  if (!row || row.version !== MATERIAL_PROCESSING_VERSION) return null;
  const snapshot = JSON.parse(row.snapshot) as PersistedFlow;
  const to = advanceFlow(materialProcessing, snapshot, { type: "PROCESSING_BROKE" } as never);
  if (to.snapshot.value === snapshot.value) return null;
  const from: FlowStep = { snapshot, actions: [] };
  await saveMaterialFlow(env, {
    machine: materialProcessing,
    machineVersion: MATERIAL_PROCESSING_VERSION,
    materialId,
    from: snapshot,
    to: to.snapshot,
    event: "PROCESSING_BROKE",
  });
  return { from, to };
}

/** The Profile of the Material that an update returned; the update found no row if it is gone. */
function profileOf(rows: { profileId: string }[], materialId: string): string {
  const [row] = rows;
  if (!row) throw new Error(`Material ${materialId} not found`);
  return row.profileId;
}

/** The durable-step API Processing needs; tests drive the same code with their own. */
export type ProcessingStep = Pick<WorkflowStep, "do" | "waitForEvent" | "sleep">;

/**
 * One Material's Processing, as the body of its Workflow instance. With `resumed` the run goes on
 * from the Material's saved flow, as the run that an app restart killed would have. A run of
 * «Сделать заново» does the same work, apart from the Material's status and with no progress lines
 * in the Chat.
 */
export async function runProcessing(
  env: Env,
  materialId: string,
  step: ProcessingStep,
  resumed = false,
) {
  /** A step whose result is JSON text: snapshots and events carry machine-specific shapes. */
  const stepJson = async <T>(name: string, run: () => Promise<T>): Promise<T> =>
    JSON.parse(await step.do(name, async () => JSON.stringify((await run()) ?? null))) as T;

  /** The generic loop: actions → steps, waits → waitForEvent, transition() outside steps. */
  const runFlow = async (spec: FlowSpec): Promise<FlowStep> => {
    let current =
      spec.resume ??
      (await stepJson(`${spec.prefix}start`, async () => {
        const started = startFlow(spec.machine, spec.input as never);
        await spec.save(null, started, "START");
        return started;
      }));
    const tellStart = spec.resume ? null : spec.notify?.(null, current, { type: "START" });
    if (tellStart) {
      const name = `${spec.prefix}start-notify`;
      await step.do(name, () => tellStart(name));
    }
    for (let n = 0; ; n++) {
      let reply: FlowEvent | null = null;
      for (const [k, action] of current.actions.entries()) {
        const run = spec.actions[action.type];
        if (!run) throw new Error(`No executor for ${spec.machine.id}.${action.type}`);
        const context = current.snapshot.context;
        const key = `${spec.prefix}${n}-${k}-${action.type}`;
        const result =
          "step" in run
            ? await stepJson(key, async () => (await run.step(context)) ?? null)
            : ((await run.flow(context, key)) ?? null);
        reply = result ?? reply;
      }
      if (isFinal(current.snapshot)) return current;

      let next: FlowEvent;
      if (reply) {
        next = reply;
      } else if (spec.waitForLearner && stopsHere(spec.machine, current.snapshot)) {
        next = await spec.waitForLearner(
          current.snapshot.value,
          current.snapshot.context,
          `${spec.prefix}${n}`,
        );
      } else {
        const type = spec.awaited?.(current.snapshot.context);
        if (!type) throw new Error(`${spec.machine.id} is stuck in ${current.snapshot.value}`);
        const { confirm } = spec;
        const context = current.snapshot.context;
        let confirmed: FlowEvent | null = null;
        for (let day = 0; !confirmed; day++) {
          const name = `${spec.prefix}${n}-wait-${type}${day === 0 ? "" : `-${day}`}`;
          let received: FlowEvent | null = null;
          // A run that goes on after a restart looks at D1 before it waits: the results may have
          // come while no run was there to take their events.
          if (spec.resume && day === 0 && confirm) {
            confirmed = await stepJson(`${name}-confirm`, () => confirm(context));
            continue;
          }
          try {
            received = (
              await step.waitForEvent<FlowEvent>(name, {
                type,
                timeout: confirm ? "1 day" : `${WORKER_WAIT_DAYS} days`,
              })
            ).payload;
          } catch (timeout) {
            if (!confirm || day + 1 >= WORKER_WAIT_DAYS) throw timeout;
          }
          confirmed = confirm
            ? await stepJson(`${name}-confirm`, () => confirm(context))
            : received;
        }
        next = confirmed;
      }

      // Pure and deterministic, so it is safe outside a step.
      const previous = current;
      current = advanceFlow(spec.machine, previous.snapshot, next as never);
      const eventType = next.type;
      await step.do(`${spec.prefix}${n}-save`, async () => {
        await spec.save(previous, current, eventType);
      });
      const tell = spec.notify?.(previous, current, next);
      if (tell) {
        const name = `${spec.prefix}${n}-notify`;
        await step.do(name, () => tell(name));
      }
    }
  };

  /** «Конспект» of this Material, as a child flow of this instance (one per `key`). */
  const digestMaterial = (rounds: number, forced: boolean, redo: boolean, key: string) => {
    const ctx = (context: unknown) => context as MaterialDigestContext;
    /** Every action after the draft has one; the machine stores it on DRAFTED. */
    const draft = (context: unknown) => {
      const d = ctx(context).draft;
      if (!d) throw new Error("materialDigest has no draft");
      return d;
    };
    /** The saved version: the one with the lowest score. */
    const best = (context: unknown) => {
      const b = ctx(context).best;
      if (!b) throw new Error("materialDigest has no reviewed draft");
      return b;
    };
    // The run of this flow for its versions: the Material's run and the key of this action.
    const flowKey = `${key}-digest`;
    return runFlow({
      machine: materialDigest,
      prefix: `${flowKey}-`,
      input: { revisionRounds: rounds, forced },
      actions: {
        writeDraft: { step: () => writeDraft(env, materialId) },
        runCodeChecks: { step: (c) => checkDraft(env, materialId, draft(c), ctx(c).rounds) },
        fixByChecks: {
          step: (c) => reviseDraft(env, materialId, draft(c), ctx(c).violations),
        },
        reviewDigest: {
          step: (c) =>
            reviewDigest(env, materialId, draft(c), ctx(c).rounds, ctx(c).violations, flowKey),
        },
        reviseByReport: {
          step: (c) => reviseDraft(env, materialId, draft(c), remarksFromReport(ctx(c).errors)),
        },
        writeRetelling: { step: () => writeRetelling(env, materialId) },
        saveDigest: {
          step: (c) =>
            saveDigest(env, materialId, best(c), ctx(c).rounds, ctx(c).retelling, flowKey),
        },
      },
      ...(redo
        ? {}
        : { notify: (_, to, event) => chatPoster(env, materialId, digestChatEvents(to, event)) }),
      save: (from, to, eventType) =>
        logTransition(env, {
          machine: materialDigest,
          materialId,
          from: from?.snapshot ?? null,
          to: to.snapshot,
          event: eventType,
        }),
    });
  };

  /**
   * «Правка Учебника» after the Digest, as a child flow of this instance (one per `key`).
   * `words` are those of the word step for «Словарь», null when it failed.
   */
  const editMaterialTextbook = async (
    rounds: number,
    key: string,
    words: MaterialProcessingContext["words"],
    redo: boolean,
  ) => {
    // Step names repeat when the same Material is processed again; this id does not.
    const stored = await stepJson<string | { runId: string; trim: boolean }>(
      `${key}-textbook-run`,
      async () => ({ runId: crypto.randomUUID(), trim: true }),
    );
    // An attempt that started before trimming stored the run id alone; it ends as it did then.
    const { runId, trim } = typeof stored === "string" ? { runId: stored, trim: false } : stored;
    const ctx = (context: unknown) => context as TextbookEditContext;
    /** Every action after the first draft has one; the machine stores it on DRAFTED. */
    const edit = (context: unknown) => {
      const e = ctx(context).edit;
      if (!e) throw new Error("textbookEdit has no edit");
      return e;
    };
    /** The edit to apply: the accepted one with the lowest score, or a trimmed one. */
    const best = (context: unknown) => {
      const b = ctx(context).best;
      if (!b) throw new Error("textbookEdit has no edit to apply");
      return b;
    };
    /** The edit a trim starts from: the one not accepted with the lowest score. */
    const reviewed = (context: unknown) => {
      const r = ctx(context).reviewed;
      if (!r) throw new Error("textbookEdit has no reviewed edit");
      return r;
    };
    return runFlow({
      machine: textbookEdit,
      prefix: `${key}-textbook-`,
      input: { revisionRounds: rounds, trim },
      actions: {
        writeEdit: { step: (c) => writeEdit(env, materialId, ctx(c).extraEntries) },
        runCodeChecks: { step: (c) => checkEditStep(env, materialId, edit(c), ctx(c).rounds) },
        fixByChecks: {
          step: (c) => reviseEdit(env, materialId, edit(c), ctx(c).violations, ctx(c).extraEntries),
        },
        reviewEdit: {
          step: (c) =>
            reviewEdit(env, materialId, edit(c), ctx(c).rounds, ctx(c).violations, runId),
        },
        reviseByReport: {
          step: (c) =>
            reviseEdit(
              env,
              materialId,
              edit(c),
              [...remarksFromReport(ctx(c).errors), ...ctx(c).violations],
              ctx(c).extraEntries,
            ),
        },
        trimEdit: { step: (c) => trimEditStep(env, materialId, reviewed(c), words) },
        applyEdit: {
          step: (c) =>
            applyEditStep(
              env,
              materialId,
              best(c),
              ctx(c).skipped,
              runId,
              words,
              forgetHelpStatements,
            ),
        },
      },
      ...(redo
        ? {}
        : { notify: (_, to, event) => chatPoster(env, materialId, textbookChatEvents(to, event)) }),
      save: (from, to, eventType) =>
        logTransition(env, {
          machine: textbookEdit,
          materialId,
          from: from?.snapshot ?? null,
          to: to.snapshot,
          event: eventType,
        }),
    });
  };

  /**
   * The Learner sees the Digest now, and the Material takes its place in the Textbook queue. A
   * repeat changes nothing.
   */
  const showDigest = () =>
    changeAndTakeTurn(env, materialId, {
      status: "digestReady",
      errorReason: null,
      // The time the Digest was first shown; a retried edit does not move it.
      processedAt: sql`coalesce(${material.processedAt}, ${Date.now()})`,
      textbookStatus: "pending",
      wordsError: null,
    });

  /** Waits until the Profile's Textbook queue gives this Material its turn. */
  const waitForTextbookTurn = async (key: string) => {
    // D1 first: after an automatic retry the Material still holds the Profile, and no turn
    // event will come for it.
    for (let i = 0; ; i++) {
      const name = `${key}-wait-${TEXTBOOK_TURN_EVENT_TYPE}-${i}`;
      const held = await stepJson(`${name}-confirm`, async () => {
        const turn = await textbookTurnOf(env, materialId);
        if (!turn) throw new Error(`Material ${materialId} not found`);
        if (turn.holds) return true;
        await takeTextbookTurn(env, turn.profileId);
        return (await textbookTurnOf(env, materialId))?.holds ?? false;
      });
      if (held) return;
      try {
        await step.waitForEvent(name, { type: TEXTBOOK_TURN_EVENT_TYPE, timeout: TURN_LOOK });
      } catch {
        // A day without the turn: look at D1 again, and ask the queue again.
      }
    }
  };

  /**
   * The Material stays readable and gives up the Textbook queue, so the edits after it go on:
   * `left` is what it shows meanwhile. «Повторить» puts it back (the API sets it pending and
   * wakes this); a wake without that is a repeated event and is ignored.
   */
  const waitForEditRetry = async (
    key: string,
    left: { textbookStatus: "failed" } | { textbookStatus: "done"; wordsError: string },
  ): Promise<FlowEvent> => {
    await step.do(`${key}-pause`, async () => {
      await drizzle(env.DB).update(material).set(left).where(eq(material.id, materialId));
      await finishTextbookEdit(env, materialId);
    });
    for (let i = 0; ; i++) {
      const name = `${key}-wait-${RETRY_EVENT_TYPE}-${i}`;
      try {
        await step.waitForEvent(name, { type: RETRY_EVENT_TYPE, timeout: LEARNER_TIMEOUT });
      } catch {
        continue; // Nobody pressed «Повторить» for a year: keep waiting.
      }
      if (await stepJson(`${name}-confirm`, () => textbookResumed(env, materialId))) break;
    }
    return { type: "RETRY" };
  };

  /**
   * Waits until the Learner queues the Material again («Повторить», «Всё равно разобрать»): the
   * queue starts it and sends the event. A wake while the Material is not started again is a
   * repeated event and is ignored. `started` asks D1 whether it is: a redo has its own.
   */
  const waitForNewStart = async (key: string, started = isResumed) => {
    for (let i = 0; ; i++) {
      const name = `${key}-wait-${RETRY_EVENT_TYPE}-${i}`;
      try {
        await step.waitForEvent(name, { type: RETRY_EVENT_TYPE, timeout: LEARNER_TIMEOUT });
      } catch {
        continue; // Nobody pressed for a year: keep waiting.
      }
      if (await stepJson(`${name}-confirm`, () => started(env, materialId))) return;
    }
  };

  /**
   * «Нет конспекта», which is not a failure: the Material gives up its place in the Textbook
   * queue, so the Materials after it go into the Textbook, and waits for «Всё равно разобрать».
   */
  const waitForAnalyzeAnyway = async (key: string): Promise<FlowEvent> => {
    await step.do(`${key}-pause`, async () => {
      const rows = await drizzle(env.DB)
        .update(material)
        .set({ status: "noLanguage", errorReason: null, textbookStatus: null })
        .where(eq(material.id, materialId))
        .returning({ profileId: material.profileId });
      await takeTextbookTurn(env, profileOf(rows, materialId));
    });
    await waitForNewStart(key);
    return { type: "ANALYZE_ANYWAY" };
  };

  const mp = (context: unknown) => context as MaterialProcessingContext;
  let final: FlowStep | null = null;
  try {
    // The edition is fixed already when the run goes on: its calls keep using that one, unless it
    // lacks a file of the current one (a Material saved by an older build).
    if (resumed)
      await step.do("repin-playbook-edition", async () => {
        await repinMissingFiles(env, materialId);
      });
    else
      await step.do("fix-playbook-edition", async () => {
        await fixCurrentEdition(env, materialId);
      });
    const start = await stepJson("sources", () => startOfRun(env, materialId, !resumed));
    const { sourceIds, redo } = Array.isArray(start) ? { sourceIds: start, redo: null } : start;

    const processing = (prefix: string, resume: FlowStep | null): FlowSpec => ({
      machine: materialProcessing,
      prefix,
      ...(resume ? { resume } : {}),
      input: {
        sourceIds,
        revisionRounds: revisionRounds(env),
        ...(redo
          ? {
              forced: redo.forced,
              redo: { readBefore: redo.readBefore, fullBefore: redo.fullBefore },
            }
          : {}),
      },
      actions: {
        enqueueExtraction: {
          step: (c) => enqueueExtraction(env, materialId, mp(c).awaiting),
        },
        judgeFiles: { step: () => judgeFiles(env, materialId) },
        writeDigest: {
          flow: async (c, key) => {
            const done = await digestMaterial(
              mp(c).revisionRounds,
              mp(c).forced,
              redo !== null,
              key,
            );
            if (done.snapshot.value === "failed") return { type: "MODEL_FAILED" };
            if (done.snapshot.value === "noLanguage") return { type: "NO_LANGUAGE" };
            const { retelling } = done.snapshot.context as MaterialDigestContext;
            return { type: "DIGEST_DONE", retelling };
          },
        },
        // The Material stays «обрабатывается» meanwhile, so «Повторить» cannot come and there is
        // no event to wait for: a plain sleep.
        pauseBeforeRetry: {
          flow: async (_c, key) => {
            await step.sleep(`${key}-sleep`, `${AUTO_RETRY_MINUTES} minutes`);
            return { type: "AUTO_RETRY" };
          },
        },
        showDigest: { step: showDigest },
        collectWords: {
          flow: async (_c, key) => {
            const found = await stepJson(`${key}-collect`, () => collectWords(env, materialId));
            const words =
              found && (await stepJson(`${key}-review`, () => reviewWords(env, materialId, found)));
            return words ? { type: "WORDS_DONE", words } : { type: "MODEL_FAILED" };
          },
        },
        editTextbook: {
          flow: async (c, key) => {
            if (redo) {
              const queue = `${key}-redo-queued`;
              if (await stepJson(queue, () => queueRedoEdit(env, materialId)))
                return { type: "TEXTBOOK_DONE", applied: true };
            }
            // Shown by the word step already, unless that one broke before it could.
            else await step.do(`${key}-digest-shown`, showDigest);
            await waitForTextbookTurn(key);
            const done = await editMaterialTextbook(
              mp(c).revisionRounds,
              key,
              mp(c).words,
              redo !== null,
            );
            return { type: "TEXTBOOK_DONE", applied: done.snapshot.value === "saved" };
          },
        },
        // The words change the Dictionary, so they wait for the turn as an edit does.
        saveWords: {
          flow: async (c, key) => {
            await waitForTextbookTurn(key);
            await step.do(`${key}-save`, () => saveWords(env, materialId, mp(c).words ?? []));
            return { type: "WORDS_SAVED" };
          },
        },
      },
      awaited: (context) => awaitedEvent(context as MaterialProcessingContext),
      confirm: async (c) => {
        const sourceId = mp(c).awaiting[0];
        return sourceId ? confirmSourceDone(env, sourceId) : null;
      },
      waitForLearner: async (state, c, key) => {
        if (state === "textbookFailed") return waitForEditRetry(key, { textbookStatus: "failed" });
        if (state === "wordsFailed")
          return waitForEditRetry(key, { textbookStatus: "done", wordsError: WORDS_NOT_TAKEN });
        if (state === "noLanguage") return waitForAnalyzeAnyway(key);
        // The Material shows «Ошибка» and gives up its place in the Textbook queue, so the
        // Materials after it go into the Textbook without it. A redo shows its failure over the
        // old lesson instead.
        await step.do(`${key}-pause`, async () => {
          const failure = mp(c).failure;
          if (redo) return failRedo(env, materialId, FAILURE_REASON[failure ?? "processingBroke"]);
          const rows = await drizzle(env.DB)
            .update(material)
            .set({
              status: "failed",
              errorReason: failure ? FAILURE_REASON[failure] : null,
              textbookStatus: null,
            })
            .where(eq(material.id, materialId))
            .returning({ profileId: material.profileId });
          await takeTextbookTurn(env, profileOf(rows, materialId));
        });
        await waitForNewStart(key, redo ? redoResumed : isResumed);
        return stepJson(`${key}-retry`, async () => ({
          type: "RETRY",
          sourceIds: await sourcesToRetry(env, materialId),
        }));
      },
      notify: (from, to, event) =>
        chatPoster(env, materialId, materialChatEvents(from, to, event), redo?.run),
      save: (from, to, eventType) =>
        saveMaterialFlow(env, {
          machine: materialProcessing,
          machineVersion: MATERIAL_PROCESSING_VERSION,
          materialId,
          from: from?.snapshot ?? null,
          to: to.snapshot,
          event: eventType,
        }),
    });

    // A step that kept failing or a wait that timed out is an event of the machine: it goes
    // to «Ошибка» (or, once the Digest is shown, ends the Textbook edit) and the loop goes on
    // with fresh step names.
    let resumeFrom: FlowStep | null = resumed
      ? await stepJson("resume", () => resumeFlow(env, materialId))
      : null;
    for (let broke = 0; ; broke++) {
      try {
        final = await runFlow(processing(broke ? `broke${broke}-` : "", resumeFrom));
        break;
      } catch (error) {
        console.error("Processing broke, telling the machine", materialId, error);
        const name = `broke${broke + 1}`;
        const moved = await stepJson(`${name}-event`, () => breakFlow(env, materialId));
        if (!moved) throw error;
        const tell = chatPoster(
          env,
          materialId,
          materialChatEvents(moved.from, moved.to, { type: "PROCESSING_BROKE" }),
          redo?.run,
        );
        if (tell) await step.do(`${name}-notify`, () => tell(`${name}-notify`));
        resumeFrom = moved.to;
      }
    }
  } catch (error) {
    // Only when the machine could not take PROCESSING_BROKE: before it started, or D1 itself
    // failed. Never leave the Textbook queue blocked.
    // Once the Digest is shown, only the Textbook edit broke: the Material stays readable.
    const redoing = await stepJson("finish-after-error-redo", async () => {
      const [row] = await drizzle(env.DB)
        .select({ state: material.redoState, runId: material.processingRunId })
        .from(material)
        .where(eq(material.id, materialId));
      return row?.state ? { run: flowRunId(materialId, row.runId, "redo") } : null;
    });
    if (redoing) {
      await step.do("finish-after-error-notify", () =>
        postMessages(
          env,
          materialId,
          "finish-after-error",
          [{ kind: "Сбой, нужен Повторить" }],
          redoing.run,
        ),
      );
      await step.do("finish-after-error", () => failRedo(env, materialId, PROCESSING_BROKE));
      throw error;
    }
    const shown = await stepJson("finish-after-error-check", async () => {
      const [row] = await drizzle(env.DB)
        .select({ status: material.status })
        .from(material)
        .where(eq(material.id, materialId));
      return row?.status === "digestReady";
    });
    // The Chat line goes first, so it is there when the card sees the final status.
    if (!shown)
      await step.do("finish-after-error-notify", () =>
        postMessages(env, materialId, "finish-after-error", [
          { kind: "Сбой обработки", reason: PROCESSING_BROKE },
        ]),
      );
    await step.do("finish-after-error", async () => {
      await drizzle(env.DB)
        .update(material)
        .set(
          shown
            ? { textbookStatus: "failed" }
            : { status: "failed", errorReason: PROCESSING_BROKE, textbookStatus: null },
        )
        .where(eq(material.id, materialId));
      await finishTextbookEdit(env, materialId);
    });
    throw error;
  }

  const ended = final;
  if (!ended) throw new Error(`Processing of ${materialId} ended without a final state`);
  await step.do("finish", () => finishProcessing(env, materialId, ended.snapshot));
}
