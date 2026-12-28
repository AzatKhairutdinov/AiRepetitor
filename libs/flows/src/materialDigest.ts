import { and, assign, setup } from "xstate";
import type { Digest, DigestAnswer } from "../../contract/src/server/api.schemas.ts";
import type { StateMeta } from "./meta.ts";

/**
 * Was «Конспект темы» up to version 2. Version 4 keeps the best version of the draft. Version 5
 * stops when the Material holds nothing about the language. Version 6 keeps the draft with the
 * fewest Code Check violations of its fixes. Version 7 has no review of the Methodologist: the
 * answer of the writer says when the Material holds nothing about the language. Version 8 has a
 * draft with no mistakes (ADR 0046). Version 10 can check the draft against the language norm
 * before it is saved (ADR 0064).
 */
export const MATERIAL_DIGEST_VERSION = 10;

/** Code-check fixes of a draft; then the one with the fewest violations is saved. */
export const MAX_CODE_FIXES = 2;

/** A draft of the writer: the lesson words of its answer and the Digest, with «Слова» built from them. */
export type DigestDraft = Omit<DigestAnswer, "noLanguage"> & Pick<Digest, "words">;

export interface MaterialDigestInput {
  /** The Learner pressed «Всё равно разобрать»: the Material gets a Digest in any case. */
  forced: boolean;
  /** The check against the language norm is on. */
  normCheck: boolean;
}

/** The draft with the fewest Code Check violations so far. */
export interface FewestDraft {
  draft: DigestDraft;
  violations: string[];
}

export interface MaterialDigestContext {
  /** The current draft, already valid by the schema of the writer's answer. */
  draft: DigestDraft | null;
  /** Code Check violations of the current draft. */
  violations: string[];
  codeFixes: number;
  /** The one to save when the fixes end with violations left; a tie goes to the later draft. */
  fewest: FewestDraft | null;
  forced: boolean;
  normCheck: boolean;
  /** The Digest only retells the Source texts: there is nothing to learn in them. */
  retelling: boolean;
}

export type MaterialDigestEvent =
  /**
   * `noLanguage`: the writer found nothing about the language in the Source texts, and code found no
   * word or example of the draft in them. Only the first draft says it.
   */
  | { type: "DRAFTED"; digest: DigestDraft; noLanguage?: boolean }
  | { type: "CHECKED"; violations: string[] }
  | { type: "SAVED" }
  | { type: "MODEL_FAILED" };

/**
 * «Конспект» of one Material: draft → Code Checks → (fix by checks)* → (check by the norm) → saved.
 * One answer of the writer holds the Digest and the lesson words (ADR 0044). The Learner sees the
 * result, except when the Material holds nothing about the language: then there is no Digest, or
 * after «Всё равно разобрать» a retelling, which the norm check skips.
 */
export const materialDigest = setup({
  types: {} as {
    input: MaterialDigestInput;
    context: MaterialDigestContext;
    events: MaterialDigestEvent;
  },
  actions: {
    /** Workflow: the Tutor writes the Digest and the lesson words, from every Source text. */
    writeDraft: () => {},
    /** Workflow: run the Code Checks and store the report. */
    runCodeChecks: () => {},
    /** Workflow: the Tutor fixes the Code Check violations. */
    fixByChecks: () => {},
    /** Workflow: compare the draft with the language norm; only the changed parts come back. */
    checkNorm: () => {},
    /** Workflow: the Tutor only retells the Source texts, with no rule of the language. */
    writeRetelling: () => {},
    /** Workflow: store the draft as the Material's Digest, replacing an earlier one. */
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
    startRetelling: assign({ retelling: true }),
    countCodeFix: assign(({ context }) => ({ codeFixes: context.codeFixes + 1 })),
  },
  guards: {
    checksPassed: ({ event }) => event.type === "CHECKED" && event.violations.length === 0,
    codeFixesLeft: ({ context }) => context.codeFixes < MAX_CODE_FIXES,
    normCheckOn: ({ context }) => context.normCheck,
    noLanguage: ({ event }) => event.type === "DRAFTED" && event.noLanguage === true,
    noLanguageByForce: ({ context, event }) =>
      event.type === "DRAFTED" && event.noLanguage === true && context.forced,
  },
}).createMachine({
  id: "materialDigest",
  initial: "drafting",
  context: ({ input }) => ({
    draft: null,
    violations: [],
    codeFixes: 0,
    fewest: null,
    forced: input.forced,
    normCheck: input.normCheck,
    retelling: false,
  }),
  states: {
    drafting: {
      meta: { owner: "tutor", title: "Черновик Конспекта" } satisfies StateMeta,
      entry: "writeDraft",
      on: {
        DRAFTED: [
          {
            guard: "noLanguageByForce",
            target: "retelling",
            actions: "startRetelling",
            description: "по языку ничего нет, разбор всё равно",
          },
          { guard: "noLanguage", target: "noLanguage", description: "по языку ничего нет" },
          { target: "codeChecks", actions: "keepDraft" },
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
            guard: and(["checksPassed", "normCheckOn"]),
            target: "normCheck",
            actions: "keepViolations",
            description: "нарушений нет, проверка по норме включена",
          },
          {
            guard: "checksPassed",
            target: "saving",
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
            guard: "normCheckOn",
            target: "normCheck",
            actions: ["keepViolations", "keepFewest", "takeFewest"],
            description: "правки кончились, нарушения остались, проверка по норме включена",
          },
          {
            target: "saving",
            actions: ["keepViolations", "keepFewest", "takeFewest"],
            description: "правки кончились, нарушения остались",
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
    normCheck: {
      meta: { owner: "tutor", title: "Проверка по норме языка" } satisfies StateMeta,
      entry: "checkNorm",
      on: {
        DRAFTED: { target: "saving", actions: "keepDraft" },
        MODEL_FAILED: { target: "saving", description: "проверка не удалась: урок как написан" },
      },
    },
    retelling: {
      meta: { owner: "tutor", title: "Пересказ материала" } satisfies StateMeta,
      entry: "writeRetelling",
      on: {
        DRAFTED: { target: "saving", actions: "keepDraft" },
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
