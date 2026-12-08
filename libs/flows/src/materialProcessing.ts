import { assign, not, setup } from "xstate";
import { type StateMeta, WAITS_FOR_LEARNER } from "./meta.ts";

/** Bump when states or context change shape; stored next to each snapshot in D1. */
export const MATERIAL_PROCESSING_VERSION = 7;

export interface MaterialProcessingInput {
  sourceIds: string[];
  /** Revision rounds of the Digest (setting REVISION_ROUNDS). */
  revisionRounds: number;
}

/** Why a Material ended in «ошибка». */
export type MaterialFailure = "noSourceRead" | "tutorUnavailable" | "processingBroke";

/** Automatic retries after PROCESSING_BROKE before the Learner gets «Повторить». */
export const MAX_AUTO_RETRIES = 1;

export interface MaterialProcessingContext {
  /** Sources whose extraction result the flow still waits for. */
  awaiting: string[];
  extracted: string[];
  failed: string[];
  revisionRounds: number;
  failure: MaterialFailure | null;
  /** The state a model failure happened in; «Повторить» goes back there. */
  failedAt: RetryPoint | null;
  /** How the Textbook edit after the Digest ended; it never fails the Material. */
  textbook: "done" | "failed" | null;
  /** Automatic retries since the last step that went through. */
  autoRetries: number;
}

/** States «Повторить» can return to after a model failure. */
export type RetryPoint = "extracting" | "digest";

export type MaterialProcessingEvent =
  | { type: "SOURCE_DONE"; sourceId: string; ok: boolean }
  | { type: "DIGEST_DONE" }
  /** The «Правка Учебника» flow ended: applied, or not (not accepted, or the model failed). */
  | { type: "TEXTBOOK_DONE"; applied: boolean }
  | { type: "MODEL_FAILED" }
  /** A step kept failing or a wait timed out outside the machine (the Workflow caught it). */
  | { type: "PROCESSING_BROKE" }
  /**
   * «Повторить». With `sourceIds`: re-extract these failed Sources, or (none) go on from the
   * failed step. Without: the Learner's «Повторить» on the Material, see `sourcesToReextract`.
   */
  | { type: "RETRY"; sourceIds?: string[]; auto?: boolean };

/** After PROCESSING_BROKE the system tries once more by itself before it asks the Learner. */
export const autoRetryDue = (context: MaterialProcessingContext) =>
  context.failure === "processingBroke" && context.autoRetries < MAX_AUTO_RETRIES;

/**
 * Failed Sources a RETRY extracts again. Once the Digest is being written from the Source texts
 * that were read, a new one could not change it, so none is. «Повторить» on the Material
 * re-extracts only when none was read.
 */
function sourcesToReextract(
  context: MaterialProcessingContext,
  sourceIds: string[] | undefined,
): string[] {
  if (context.failedAt === "digest") return [];
  if (sourceIds) return sourceIds.filter((id) => context.failed.includes(id));
  return context.failure === "noSourceRead" ? context.failed : [];
}

/** «Обработка материала». Decides only; the Workflow runs each named action as a durable step. */
export const materialProcessing = setup({
  types: {} as {
    input: MaterialProcessingInput;
    context: MaterialProcessingContext;
    events: MaterialProcessingEvent;
  },
  actions: {
    /** Workflow: one extraction job per Source. */
    enqueueExtraction: () => {},
    /** Workflow: the «Конспект» flow of this Material. */
    writeDigest: () => {},
    /**
     * Workflow: the Digest is shown; once the Profile's Textbook queue gives this Material its
     * turn, the «Правка Учебника» flow.
     */
    editTextbook: () => {},
    recordTextbook: assign(({ event }) =>
      event.type === "TEXTBOOK_DONE" ? { textbook: event.applied ? "done" : "failed" } : {},
    ),
    recordSource: assign(({ context, event }) => {
      if (event.type !== "SOURCE_DONE" || !context.awaiting.includes(event.sourceId)) return {};
      return {
        autoRetries: 0,
        awaiting: context.awaiting.filter((id) => id !== event.sourceId),
        extracted: event.ok ? [...context.extracted, event.sourceId] : context.extracted,
        failed: event.ok ? context.failed : [...context.failed, event.sourceId],
      };
    }),
    noSourceRead: assign({ failure: "noSourceRead" as const, failedAt: null }),
    processingBroke: assign((_, params: { at: RetryPoint }) => ({
      failure: "processingBroke" as const,
      failedAt: params.at,
    })),
    textbookBroke: assign({ textbook: "failed" as const }),
    resetAutoRetries: assign({ autoRetries: 0 }),
    tutorUnavailable: assign((_, params: { at: RetryPoint }) => ({
      failure: "tutorUnavailable" as const,
      failedAt: params.at,
    })),
    retrySources: assign(({ context, event }) => {
      if (event.type !== "RETRY") return {};
      const reextract = sourcesToReextract(context, event.sourceIds);
      return {
        autoRetries: context.autoRetries + (event.auto ? 1 : 0),
        awaiting: reextract,
        failed: context.failed.filter((id) => !reextract.includes(id)),
        failure: null,
        failedAt: null,
      };
    }),
    clearFailure: assign(({ context, event }) => ({
      failure: null,
      failedAt: null,
      autoRetries: context.autoRetries + (event.type === "RETRY" && event.auto ? 1 : 0),
    })),
  },
  guards: {
    noneExtracted: ({ context }) => context.awaiting.length === 0 && context.extracted.length === 0,
    allFinished: ({ context }) => context.awaiting.length === 0,
    retriesSources: ({ context, event }) =>
      event.type === "RETRY" && sourcesToReextract(context, event.sourceIds).length > 0,
    failedAt: ({ context }, params: { at: RetryPoint }) => context.failedAt === params.at,
    /** An automatic RETRY counts only while one is due; a Learner's always does. */
    retryAllowed: ({ context, event }) =>
      event.type === "RETRY" && (!event.auto || autoRetryDue(context)),
  },
}).createMachine({
  id: "materialProcessing",
  initial: "extracting",
  context: ({ input }) => ({
    awaiting: [...input.sourceIds],
    extracted: [],
    failed: [],
    revisionRounds: input.revisionRounds,
    failure: null,
    failedAt: null,
    textbook: null,
    autoRetries: 0,
  }),
  states: {
    extracting: {
      meta: { owner: "worker", title: "Извлечение текста из Исходников" } satisfies StateMeta,
      entry: "enqueueExtraction",
      on: {
        SOURCE_DONE: { actions: "recordSource" },
        PROCESSING_BROKE: {
          target: "failed",
          actions: { type: "processingBroke", params: { at: "extracting" } },
        },
      },
      always: [
        {
          guard: "noneExtracted",
          target: "failed",
          actions: "noSourceRead",
          description: "ни один Исходник не прочитан",
        },
        {
          guard: "allFinished",
          target: "digest",
          description: "все Исходники обработаны",
        },
      ],
    },
    digest: {
      meta: { owner: "system", title: "Конспект Материала" } satisfies StateMeta,
      entry: "writeDigest",
      on: {
        DIGEST_DONE: { target: "textbook", actions: "resetAutoRetries" },
        MODEL_FAILED: {
          target: "failed",
          actions: { type: "tutorUnavailable", params: { at: "digest" } },
        },
        PROCESSING_BROKE: {
          target: "failed",
          actions: { type: "processingBroke", params: { at: "digest" } },
        },
      },
    },
    textbook: {
      meta: { owner: "system", title: "Правка Учебника, по очереди Профиля" } satisfies StateMeta,
      entry: "editTextbook",
      on: {
        TEXTBOOK_DONE: { target: "done", actions: "recordTextbook" },
        // The Digest is shown already: a broken Textbook edit does not fail the Material.
        PROCESSING_BROKE: { target: "done", actions: "textbookBroke" },
      },
    },
    done: {
      type: "final",
      meta: { owner: "system", title: "Конспект готов" } satisfies StateMeta,
    },
    failed: {
      // Not final: the Processing stops here and waits for «Повторить» from the Learner.
      tags: [WAITS_FOR_LEARNER],
      meta: { owner: "system", title: "Ошибка, кнопка «Повторить»" } satisfies StateMeta,
      on: {
        RETRY: [
          {
            guard: not("retryAllowed"),
            description: "автоповтор уже был",
          },
          {
            guard: "retriesSources",
            target: "extracting",
            actions: "retrySources",
            description: "повторить упавшие Исходники",
          },
          {
            guard: { type: "failedAt", params: { at: "digest" } },
            target: "digest",
            actions: "clearFailure",
            description: "с Конспекта",
          },
          {
            guard: { type: "failedAt", params: { at: "extracting" } },
            target: "extracting",
            actions: "clearFailure",
            description: "с извлечения",
          },
        ],
      },
    },
  },
});

/** The Workflow event the flow waits for next, or null when it waits for nothing. */
export function awaitedEvent(context: MaterialProcessingContext): string | null {
  const next = context.awaiting[0];
  return next === undefined ? null : sourceDoneEventType(next);
}

/** Workflow event type that wakes a Processing waiting in «Ошибка» after «Повторить». */
export const RETRY_EVENT_TYPE = "retry";

/** Workflow event type: the Profile's Textbook queue gave this Material its turn. */
export const TEXTBOOK_TURN_EVENT_TYPE = "textbook-turn";

/** Workflow event type carrying one Source's extraction result. */
export const sourceDoneEventType = (sourceId: string) => `source-${sourceId}`;
