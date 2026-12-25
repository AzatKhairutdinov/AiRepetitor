import { assign, setup } from "xstate";
import type { TextbookEdit } from "../../contract/src/server/api.schemas.ts";
import { MAX_CODE_FIXES } from "./materialDigest.ts";
import type { StateMeta } from "./meta.ts";
import { type ReviewError, pickBest } from "./review.ts";

/**
 * Version 3 adds the correct part of an edit that stays not accepted. Version 4 keeps the edit with
 * the fewest Code Check violations of its fixes.
 */
export const TEXTBOOK_EDIT_VERSION = 4;

export interface TextbookEditInput {
  /** Revision rounds after the Methodologist (setting REVISION_ROUNDS, default 1). */
  revisionRounds: number;
  /** False for an attempt that started before trimming: it ends as it did then. */
  trim: boolean;
}

/** A reviewed edit that was not accepted, with the findings of its review. */
export interface ReviewedEdit {
  round: number;
  score: number | null;
  edit: TextbookEdit;
  errors: ReviewError[];
}

/** The edit to apply. */
export interface BestEdit {
  /** Revision rounds done when it was reviewed; 0 is the first edit. */
  round: number;
  /** Null for a review event stored before scores existed. */
  score: number | null;
  edit: TextbookEdit;
}

/** The edit with the fewest Code Check violations since the last review. */
export interface FewestEdit {
  edit: TextbookEdit;
  violations: string[];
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
  /** The one to review when the fixes end with violations left; a tie goes to the later edit. */
  fewest: FewestEdit | null;
  errors: ReviewError[];
  rounds: number;
  revisionRounds: number;
  trim: boolean;
  /** The not accepted edit with the lowest score so far: the one to trim. */
  reviewed: ReviewedEdit | null;
  /**
   * The edit to apply: the accepted one with the lowest score, a tie goes to the later round.
   * With none accepted, what is left of the reviewed one.
   */
  best: BestEdit | null;
  /** The rules and words of which a trim let nothing in. */
  skipped: string[];
}

export type TextbookEditEvent =
  | { type: "DRAFTED"; edit: TextbookEdit }
  /** The edit changes Entries the Tutor saw only by title: these. */
  | { type: "NEEDS_ENTRIES"; edit: TextbookEdit; entries: string[] }
  | { type: "CHECKED"; violations: string[] }
  /** `score` is the weighted error score of the edit (content/weights.yaml); old events have none. */
  | { type: "REVIEWED"; passed: boolean; errors: ReviewError[]; score?: number }
  /** The reviewed edit without its wrong parts; `empty` when nothing is left to add. */
  | { type: "TRIMMED"; edit: TextbookEdit; skipped: string[]; empty: boolean }
  /** Applied; `touched` names the Entries it changed, for the Chat; old events skip nothing. */
  | { type: "SAVED"; touched: string[]; skipped?: string[] }
  | { type: "MODEL_FAILED" };

/** Accepted: the Methodologist found nothing and no Code Check violation is left. */
const isAccepted = (context: TextbookEditContext, event: TextbookEditEvent) =>
  event.type === "REVIEWED" && event.passed && context.violations.length === 0;

/**
 * «Правка Учебника» after one Digest: the Tutor's operations on the touched Entries → Code Checks →
 * (fix by checks)* → Methodologist → (revision → Code Checks → Methodologist) × N → applied.
 * When no edit was accepted (a finding or a Code Check violation is left), code removes the wrong
 * parts of the one with the lowest score and applies the rest (ADR 0027). With nothing left the
 * Textbook stays as it was. An accepted edit is applied at once, so today only one can be accepted;
 * the best accepted one is applied all the same.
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
    /** Workflow: remove the wrong parts of the reviewed edit; no model is called. */
    trimEdit: () => {},
    /** Workflow: apply every operation of the edit to apply in one D1 batch. */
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
    keepFewest: assign(({ context, event }) => {
      if (event.type !== "CHECKED" || !context.edit) return {};
      if (context.fewest && context.fewest.violations.length < event.violations.length) return {};
      return { fewest: { edit: context.edit, violations: event.violations } };
    }),
    /** After the last fix: the edit with the fewest violations is the current one again. */
    takeFewest: assign(({ context }) => context.fewest ?? {}),
    /** Runs before `startRound` on every review: an accepted edit is a version to pick from. */
    keepBest: assign(({ context, event }) => {
      if (event.type !== "REVIEWED" || !isAccepted(context, event) || !context.edit) return {};
      const version = {
        round: context.rounds,
        score: event.score ?? null,
        edit: context.edit,
        accepted: true,
      };
      const kept = context.best ? [{ ...context.best, accepted: true }, version] : [version];
      const picked = pickBest(kept, { acceptedOnly: true });
      return { best: picked && { round: picked.round, score: picked.score, edit: picked.edit } };
    }),
    /** Runs before `startRound`: of the edits not accepted, the best one is kept for a trim. */
    keepReviewed: assign(({ context, event }) => {
      if (event.type !== "REVIEWED" || !context.edit) return {};
      const version = {
        round: context.rounds,
        score: event.score ?? null,
        edit: context.edit,
        errors: event.errors,
      };
      return { reviewed: pickBest(context.reviewed ? [context.reviewed, version] : [version]) };
    }),
    keepTrimmed: assign(({ context, event }) => {
      if (event.type !== "TRIMMED" || !context.reviewed) return {};
      const { round, score } = context.reviewed;
      return { best: { round, score, edit: event.edit }, skipped: event.skipped };
    }),
    countCodeFix: assign(({ context }) => ({ codeFixes: context.codeFixes + 1 })),
    startRound: assign(({ context, event }) =>
      event.type === "REVIEWED"
        ? { errors: event.errors, rounds: context.rounds + 1, codeFixes: 0, fewest: null }
        : {},
    ),
  },
  guards: {
    canWiden: ({ context }) => !context.widened,
    checksPassed: ({ event }) => event.type === "CHECKED" && event.violations.length === 0,
    codeFixesLeft: ({ context }) => context.codeFixes < MAX_CODE_FIXES,
    accepted: ({ context, event }) => isAccepted(context, event),
    roundsLeft: ({ context }) => context.rounds < context.revisionRounds,
    canTrim: ({ context }) => context.trim,
    somethingLeft: ({ event }) => event.type === "TRIMMED" && !event.empty,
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
    fewest: null,
    errors: [],
    rounds: 0,
    revisionRounds: input.revisionRounds,
    trim: input.trim,
    reviewed: null,
    best: null,
    skipped: [],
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
            actions: ["keepViolations", "keepFewest"],
            description: "есть нарушения, правка кодом не кончилась",
          },
          {
            target: "reviewing",
            actions: ["keepViolations", "keepFewest", "takeFewest"],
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
          {
            guard: "accepted",
            target: "saving",
            actions: "keepBest",
            description: "правка принята",
          },
          {
            guard: "roundsLeft",
            target: "revising",
            actions: ["keepBest", "keepReviewed", "startRound"],
            description: "есть круг правки",
          },
          {
            guard: "canTrim",
            target: "trimming",
            actions: "keepReviewed",
            description: "круги правки кончились",
          },
          { target: "rejected", description: "попытка начата до отсева неверных частей" },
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
    trimming: {
      meta: { owner: "code", title: "Отсев неверных частей" } satisfies StateMeta,
      entry: "trimEdit",
      on: {
        TRIMMED: [
          {
            guard: "somethingLeft",
            target: "saving",
            actions: "keepTrimmed",
            description: "есть что добавить",
          },
          { target: "rejected", description: "добавить нечего" },
        ],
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
