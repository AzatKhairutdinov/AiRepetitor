import { assign, setup } from "xstate";
import type { Digest } from "../../contract/src/server/api.schemas.ts";
import type { StateMeta } from "./meta.ts";
import { type ReviewError, pickBest } from "./review.ts";

/** Was «Конспект темы» up to version 2. Version 4 keeps the best version of the draft. */
export const MATERIAL_DIGEST_VERSION = 4;

/** Code-check fixes per draft before it goes to the Methodologist anyway; not a revision round. */
export const MAX_CODE_FIXES = 2;

export interface MaterialDigestInput {
  /** Revision rounds after the Methodologist (setting REVISION_ROUNDS, default 1). */
  revisionRounds: number;
}

/** The version with the lowest score so far: the draft as the Methodologist reviewed it. */
export interface BestDraft {
  /** Revision rounds done when it was reviewed; 0 is the first draft. */
  round: number;
  /** Null for a review event stored before scores existed. */
  score: number | null;
  draft: Digest;
}

export interface MaterialDigestContext {
  /** The current draft, already valid by the Digest schema. */
  draft: Digest | null;
  /** Code Check violations of the current draft. */
  violations: string[];
  codeFixes: number;
  /** Methodologist findings of the last review. */
  errors: ReviewError[];
  /** Revision rounds done. */
  rounds: number;
  revisionRounds: number;
  /** The version to save: the lowest score, a tie goes to the later round. */
  best: BestDraft | null;
}

export type MaterialDigestEvent =
  | { type: "DRAFTED"; digest: Digest }
  | { type: "CHECKED"; violations: string[] }
  /** `score` is the weighted error score of the draft (content/weights.yaml); old events have none. */
  | { type: "REVIEWED"; passed: boolean; errors: ReviewError[]; score?: number }
  /** Saved; `pickedRound` is the round of the saved version, `lastRound` the last round done. */
  | { type: "SAVED"; pickedRound: number; lastRound: number }
  | { type: "MODEL_FAILED" };

/**
 * «Конспект» of one Material: draft → Code Checks → (fix by checks)* → Methodologist →
 * (revision → Code Checks → Methodologist) × N → saved. The Learner sees the result in any case.
 */
export const materialDigest = setup({
  types: {} as {
    input: MaterialDigestInput;
    context: MaterialDigestContext;
    events: MaterialDigestEvent;
  },
  actions: {
    /** Workflow: the Tutor writes the Digest by the Template, from every Source text. */
    writeDraft: () => {},
    /** Workflow: run the Code Checks and store the report. */
    runCodeChecks: () => {},
    /** Workflow: the Tutor fixes the Code Check violations. */
    fixByChecks: () => {},
    /** Workflow: the Methodologist checks the draft against the Source texts and stores the report. */
    reviewDigest: () => {},
    /** Workflow: the Tutor revises by the Methodologist's report. */
    reviseByReport: () => {},
    /** Workflow: store the best version as the Material's Digest, replacing an earlier one. */
    saveDigest: () => {},
    keepDraft: assign(({ event }) => (event.type === "DRAFTED" ? { draft: event.digest } : {})),
    keepViolations: assign(({ event }) =>
      event.type === "CHECKED" ? { violations: event.violations } : {},
    ),
    /** Runs before `startRound` on every review: the reviewed draft is a version to pick from. */
    keepBest: assign(({ context, event }) => {
      if (event.type !== "REVIEWED" || !context.draft) return {};
      const version = { round: context.rounds, score: event.score ?? null, draft: context.draft };
      return { best: pickBest(context.best ? [context.best, version] : [version]) };
    }),
    countCodeFix: assign(({ context }) => ({ codeFixes: context.codeFixes + 1 })),
    startRound: assign(({ context, event }) =>
      event.type === "REVIEWED"
        ? { errors: event.errors, rounds: context.rounds + 1, codeFixes: 0 }
        : {},
    ),
  },
  guards: {
    checksPassed: ({ event }) => event.type === "CHECKED" && event.violations.length === 0,
    codeFixesLeft: ({ context }) => context.codeFixes < MAX_CODE_FIXES,
    reviewPassed: ({ event }) => event.type === "REVIEWED" && event.passed,
    roundsLeft: ({ context }) => context.rounds < context.revisionRounds,
  },
}).createMachine({
  id: "materialDigest",
  initial: "drafting",
  context: ({ input }) => ({
    draft: null,
    violations: [],
    codeFixes: 0,
    errors: [],
    rounds: 0,
    revisionRounds: input.revisionRounds,
    best: null,
  }),
  states: {
    drafting: {
      meta: { owner: "tutor", title: "Черновик Конспекта" } satisfies StateMeta,
      entry: "writeDraft",
      on: {
        DRAFTED: { target: "codeChecks", actions: "keepDraft" },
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
        DRAFTED: { target: "codeChecks", actions: "keepDraft" },
        MODEL_FAILED: "failed",
      },
    },
    reviewing: {
      meta: { owner: "methodologist", title: "Проверка Методиста" } satisfies StateMeta,
      entry: "reviewDigest",
      on: {
        REVIEWED: [
          {
            guard: "reviewPassed",
            target: "saving",
            actions: "keepBest",
            description: "ошибок нет",
          },
          {
            guard: "roundsLeft",
            target: "revising",
            actions: ["keepBest", "startRound"],
            description: "есть круг правки",
          },
          { target: "saving", actions: "keepBest", description: "круги правки кончились" },
        ],
        MODEL_FAILED: "failed",
      },
    },
    revising: {
      meta: { owner: "tutor", title: "Правка по Отчёту о проверке" } satisfies StateMeta,
      entry: "reviseByReport",
      on: {
        DRAFTED: { target: "codeChecks", actions: "keepDraft" },
        MODEL_FAILED: "failed",
      },
    },
    saving: {
      meta: { owner: "code", title: "Сохранение Конспекта" } satisfies StateMeta,
      entry: "saveDigest",
      on: { SAVED: "saved" },
    },
    saved: {
      type: "final",
      meta: { owner: "system", title: "Показан Ученику" } satisfies StateMeta,
    },
    failed: {
      type: "final",
      meta: { owner: "system", title: "Модель недоступна" } satisfies StateMeta,
    },
  },
});
