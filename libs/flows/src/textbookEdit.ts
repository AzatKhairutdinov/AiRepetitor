import { assign, setup } from "xstate";
import type { TextbookEdit } from "../../contract/src/server/api.schemas.ts";
import { MAX_CODE_FIXES } from "./materialDigest.ts";
import type { StateMeta } from "./meta.ts";
import type { ReviewError } from "./review.ts";

export const TEXTBOOK_EDIT_VERSION = 1;

export interface TextbookEditInput {
  /** Revision rounds after the Methodologist (setting REVISION_ROUNDS, default 1). */
  revisionRounds: number;
}

export interface TextbookEditContext {
  /** The current edit, already valid by the TextbookEdit schema. */
  edit: TextbookEdit | null;
  /**
   * Entries the Tutor gets in full besides those the code picked by title: the ones its first
   * edit changed without seeing them.
   */
  extraEntries: string[];
  /** The Tutor's request was already widened by such Entries once. */
  widened: boolean;
  violations: string[];
  codeFixes: number;
  errors: ReviewError[];
  rounds: number;
  revisionRounds: number;
}

export type TextbookEditEvent =
  | { type: "DRAFTED"; edit: TextbookEdit }
  /** The edit changes Entries the Tutor saw only by title: these. */
  | { type: "NEEDS_ENTRIES"; edit: TextbookEdit; entries: string[] }
  | { type: "CHECKED"; violations: string[] }
  | { type: "REVIEWED"; passed: boolean; errors: ReviewError[] }
  /** Applied; `touched` names the Entries it changed, for the Chat. */
  | { type: "SAVED"; touched: string[] }
  | { type: "MODEL_FAILED" };

/**
 * «Правка Учебника» after one Digest: the Tutor's operations on the touched Entries → Code Checks →
 * (fix by checks)* → Methodologist → (revision → Code Checks → Methodologist) × N → applied at once.
 * An edit the Methodologist did not accept, or one with Code Check violations left, is not applied:
 * the Textbook stays as it was.
 */
export const textbookEdit = setup({
  types: {} as {
    input: TextbookEditInput;
    context: TextbookEditContext;
    events: TextbookEditEvent;
  },
  actions: {
    /** Workflow: the Tutor writes the edit from the new Digest and the touched Entries. */
    writeEdit: () => {},
    /** Workflow: run the Code Checks of the edit and store the report. */
    runCodeChecks: () => {},
    /** Workflow: the Tutor fixes the Code Check violations. */
    fixByChecks: () => {},
    /** Workflow: the Methodologist checks the edit against the Digest and stores the report. */
    reviewEdit: () => {},
    /** Workflow: the Tutor revises by the Methodologist's report. */
    reviseByReport: () => {},
    /** Workflow: apply every operation in one D1 batch. */
    applyEdit: () => {},
    keepEdit: assign(({ event }) =>
      event.type === "DRAFTED" || event.type === "NEEDS_ENTRIES" ? { edit: event.edit } : {},
    ),
    widen: assign(({ context, event }) =>
      event.type === "NEEDS_ENTRIES"
        ? { extraEntries: [...context.extraEntries, ...event.entries], widened: true }
        : {},
    ),
    keepViolations: assign(({ event }) =>
      event.type === "CHECKED" ? { violations: event.violations } : {},
    ),
    countCodeFix: assign(({ context }) => ({ codeFixes: context.codeFixes + 1 })),
    startRound: assign(({ context, event }) =>
      event.type === "REVIEWED"
        ? { errors: event.errors, rounds: context.rounds + 1, codeFixes: 0 }
        : {},
    ),
  },
  guards: {
    canWiden: ({ context }) => !context.widened,
    checksPassed: ({ event }) => event.type === "CHECKED" && event.violations.length === 0,
    codeFixesLeft: ({ context }) => context.codeFixes < MAX_CODE_FIXES,
    /** Accepted: the Methodologist found nothing and no Code Check violation is left. */
    accepted: ({ context, event }) =>
      event.type === "REVIEWED" && event.passed && context.violations.length === 0,
    roundsLeft: ({ context }) => context.rounds < context.revisionRounds,
  },
}).createMachine({
  id: "textbookEdit",
  initial: "drafting",
  context: ({ input }) => ({
    edit: null,
    extraEntries: [],
    widened: false,
    violations: [],
    codeFixes: 0,
    errors: [],
    rounds: 0,
    revisionRounds: input.revisionRounds,
  }),
  states: {
    drafting: {
      meta: { owner: "tutor", title: "Правка Учебника" } satisfies StateMeta,
      entry: "writeEdit",
      on: {
        DRAFTED: { target: "codeChecks", actions: "keepEdit" },
        NEEDS_ENTRIES: [
          {
            guard: "canWiden",
            target: "drafting",
            reenter: true,
            actions: ["keepEdit", "widen"],
            description: "правка меняет Пункты, которых не было во входе: один повтор с ними",
          },
          { target: "codeChecks", actions: "keepEdit", description: "повтор уже был" },
        ],
        MODEL_FAILED: "failed",
      },
    },
    codeChecks: {
      meta: { owner: "code", title: "Проверки кодом" } satisfies StateMeta,
      entry: "runCodeChecks",
      on: {
        CHECKED: [
          {
            guard: "checksPassed",
            target: "reviewing",
            actions: "keepViolations",
            description: "нарушений нет",
          },
          {
            guard: "codeFixesLeft",
            target: "fixingByChecks",
            actions: "keepViolations",
            description: "есть нарушения, правка кодом не кончилась",
          },
          {
            target: "reviewing",
            actions: "keepViolations",
            description: "нарушения остались, идут в отчёт",
          },
        ],
      },
    },
    fixingByChecks: {
      meta: { owner: "tutor", title: "Правка по Проверкам кодом" } satisfies StateMeta,
      entry: ["countCodeFix", "fixByChecks"],
      on: {
        DRAFTED: { target: "codeChecks", actions: "keepEdit" },
        MODEL_FAILED: "failed",
      },
    },
    reviewing: {
      meta: { owner: "methodologist", title: "Проверка Методиста" } satisfies StateMeta,
      entry: "reviewEdit",
      on: {
        REVIEWED: [
          { guard: "accepted", target: "saving", description: "правка принята" },
          {
            guard: "roundsLeft",
            target: "revising",
            actions: "startRound",
            description: "есть круг правки",
          },
          { target: "rejected", description: "круги правки кончились" },
        ],
        MODEL_FAILED: "failed",
      },
    },
    revising: {
      meta: { owner: "tutor", title: "Правка по Отчёту о проверке" } satisfies StateMeta,
      entry: "reviseByReport",
      on: {
        DRAFTED: { target: "codeChecks", actions: "keepEdit" },
        MODEL_FAILED: "failed",
      },
    },
    saving: {
      meta: { owner: "code", title: "Применение правки" } satisfies StateMeta,
      entry: "applyEdit",
      on: { SAVED: "saved" },
    },
    saved: {
      type: "final",
      meta: { owner: "system", title: "Учебник дополнен" } satisfies StateMeta,
    },
    rejected: {
      type: "final",
      meta: {
        owner: "system",
        title: "Правка не принята, Учебник без изменений",
      } satisfies StateMeta,
    },
    failed: {
      type: "final",
      meta: { owner: "system", title: "Модель недоступна" } satisfies StateMeta,
    },
  },
});
