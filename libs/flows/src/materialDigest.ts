import { assign, setup } from "xstate";
import type { Digest } from "../../contract/src/server/api.schemas.ts";
import type { StateMeta } from "./meta.ts";
import { type ReviewError, pickBest } from "./review.ts";

/**
 * Was «Конспект темы» up to version 2. Version 4 keeps the best version of the draft. Version 5
 * stops when the Material holds nothing about the language. Version 6 keeps the draft with the
 * fewest Code Check violations of its fixes.
 */
export const MATERIAL_DIGEST_VERSION = 6;

/** Code-check fixes per draft before it goes to the Methodologist anyway; not a revision round. */
export const MAX_CODE_FIXES = 2;

export interface MaterialDigestInput {
  /** Revision rounds after the Methodologist (setting REVISION_ROUNDS, default 1). */
  revisionRounds: number;
  /** The Learner pressed «Всё равно разобрать»: the Material gets a Digest in any case. */
  forced: boolean;
}

/** The version with the lowest score so far: the draft as the Methodologist reviewed it. */
export interface BestDraft {
  /** Revision rounds done when it was reviewed; 0 is the first draft. */
  round: number;
  /** Null for a review event stored before scores existed. */
  score: number | null;
  draft: Digest;
}

/** The draft with the fewest Code Check violations since the last review. */
export interface FewestDraft {
  draft: Digest;
  violations: string[];
}

export interface MaterialDigestContext {
  /** The current draft, already valid by the Digest schema. */
  draft: Digest | null;
  /** Code Check violations of the current draft. */
  violations: string[];
  codeFixes: number;
  /** The one to review when the fixes end with violations left; a tie goes to the later draft. */
  fewest: FewestDraft | null;
  /** Methodologist findings of the last review. */
  errors: ReviewError[];
  /** Revision rounds done. */
  rounds: number;
  revisionRounds: number;
  forced: boolean;
  /** The Digest only retells the Source texts: there is nothing to learn in them. */
  retelling: boolean;
  /** The version to save: the lowest score, a tie goes to the later round. */
  best: BestDraft | null;
}

export type MaterialDigestEvent =
  | { type: "DRAFTED"; digest: Digest }
  | { type: "CHECKED"; violations: string[] }
  /**
   * `score` is the weighted error score of the draft (content/weights.yaml); old events have none.
   * `noLanguage`: the Methodologist found nothing about the language in the Source texts, and code
   * found no word or example of the draft in them.
   */
  | {
      type: "REVIEWED";
      passed: boolean;
      errors: ReviewError[];
      score?: number;
      noLanguage?: boolean;
    }
  /** Saved; `pickedRound` is the round of the saved version, `lastRound` the last round done. */
  | { type: "SAVED"; pickedRound: number; lastRound: number }
  | { type: "MODEL_FAILED" };

/**
 * «Конспект» of one Material: draft → Code Checks → (fix by checks)* → Methodologist →
 * (revision → Code Checks → Methodologist) × N → saved. The Learner sees the result, except when
 * the Material holds nothing about the language: then there is no Digest, or after «Всё равно
 * разобрать» a retelling.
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
    /** Workflow: the Tutor only retells the Source texts, with no rule of the language. */
    writeRetelling: () => {},
    /** Workflow: store the best version as the Material's Digest, replacing an earlier one. */
    saveDigest: () => {},
    keepDraft: assign(({ event }) => (event.type === "DRAFTED" ? { draft: event.digest } : {})),
    keepViolations: assign(({ event }) =>
      event.type === "CHECKED" ? { violations: event.violations } : {},
    ),
    keepFewest: assign(({ context, event }) => {
      if (event.type !== "CHECKED" || !context.draft) return {};
      if (context.fewest && context.fewest.violations.length < event.violations.length) return {};
      return { fewest: { draft: context.draft, violations: event.violations } };
    }),
    /** After the last fix: the draft with the fewest violations is the current one again. */
    takeFewest: assign(({ context }) => context.fewest ?? {}),
    /** Runs before `startRound` on every review: the reviewed draft is a version to pick from. */
    keepBest: assign(({ context, event }) => {
      if (event.type !== "REVIEWED" || !context.draft) return {};
      const version = { round: context.rounds, score: event.score ?? null, draft: context.draft };
      return { best: pickBest(context.best ? [context.best, version] : [version]) };
    }),
    startRetelling: assign({ retelling: true }),
    /** The retelling is saved as it is: it takes the place of the versions reviewed before it. */
    keepRetelling: assign(({ context, event }) =>
      event.type === "DRAFTED"
        ? {
            draft: event.digest,
            best: { round: context.rounds, score: null, draft: event.digest },
          }
        : {},
    ),
    countCodeFix: assign(({ context }) => ({ codeFixes: context.codeFixes + 1 })),
    startRound: assign(({ context, event }) =>
      event.type === "REVIEWED"
        ? { errors: event.errors, rounds: context.rounds + 1, codeFixes: 0, fewest: null }
        : {},
    ),
  },
  guards: {
    checksPassed: ({ event }) => event.type === "CHECKED" && event.violations.length === 0,
    codeFixesLeft: ({ context }) => context.codeFixes < MAX_CODE_FIXES,
    reviewPassed: ({ event }) => event.type === "REVIEWED" && event.passed,
    roundsLeft: ({ context }) => context.rounds < context.revisionRounds,
    noLanguage: ({ event }) => event.type === "REVIEWED" && event.noLanguage === true,
    noLanguageByForce: ({ context, event }) =>
      event.type === "REVIEWED" && event.noLanguage === true && context.forced,
  },
}).createMachine({
  id: "materialDigest",
  initial: "drafting",
  context: ({ input }) => ({
    draft: null,
    violations: [],
    codeFixes: 0,
    fewest: null,
    errors: [],
    rounds: 0,
    revisionRounds: input.revisionRounds,
    forced: input.forced,
    retelling: false,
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
            guard: "noLanguageByForce",
            target: "retelling",
            actions: "startRetelling",
            description: "по языку ничего нет, разбор всё равно",
          },
          { guard: "noLanguage", target: "noLanguage", description: "по языку ничего нет" },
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
    retelling: {
      meta: { owner: "tutor", title: "Пересказ материала" } satisfies StateMeta,
      entry: "writeRetelling",
      on: {
        DRAFTED: { target: "saving", actions: "keepRetelling" },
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
    noLanguage: {
      type: "final",
      meta: { owner: "system", title: "По языку ничего нет, Конспекта нет" } satisfies StateMeta,
    },
    failed: {
      type: "final",
      meta: { owner: "system", title: "Модель недоступна" } satisfies StateMeta,
    },
  },
});
