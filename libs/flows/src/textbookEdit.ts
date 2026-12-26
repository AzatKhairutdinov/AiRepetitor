import { assign, setup } from "xstate";
import type { TextbookEdit } from "../../contract/src/server/api.schemas.ts";
import { MAX_CODE_FIXES } from "./materialDigest.ts";
import type { StateMeta } from "./meta.ts";

/**
 * Version 3 adds the correct part of an edit that stays not accepted. Version 4 keeps the edit with
 * the fewest Code Check violations of its fixes. Version 5 has no review of the Methodologist.
 * Version 6 has an edit with no false mistakes (ADR 0046).
 */
export const TEXTBOOK_EDIT_VERSION = 6;

export interface TextbookEditInput {
  /** False for an attempt that started before trimming: it ends as it did then. */
  trim: boolean;
}

/** The edit with the fewest Code Check violations so far. */
export interface FewestEdit {
  edit: TextbookEdit;
  violations: string[];
}

export interface TextbookEditContext {
  /** The current edit, already valid by the TextbookEdit schema. */
  edit: TextbookEdit | null;
  /**
   * Entries the Tutor gets in full besides those the code picked: the ones its first answer asked
   * for or changed without seeing them.
   */
  extraEntries: string[];
  /** The Tutor's request was already widened by such Entries once. */
  widened: boolean;
  violations: string[];
  codeFixes: number;
  /** The one to trim when the fixes end with violations left; a tie goes to the later edit. */
  fewest: FewestEdit | null;
  trim: boolean;
  /** The rules and words of which a trim let nothing in. */
  skipped: string[];
}

export type TextbookEditEvent =
  | { type: "DRAFTED"; edit: TextbookEdit }
  /** The Tutor asks for Entries, or changes some that it saw only in the contents list: these. */
  | { type: "NEEDS_ENTRIES"; edit: TextbookEdit; entries: string[] }
  | { type: "CHECKED"; violations: string[] }
  /** The edit without its wrong parts; `empty` when nothing is left to add. */
  | { type: "TRIMMED"; edit: TextbookEdit; skipped: string[]; empty: boolean }
  /** Applied; `touched` names the Entries it changed, for the Chat; old events skip nothing. */
  | { type: "SAVED"; touched: string[]; skipped?: string[] }
  | { type: "MODEL_FAILED" };

/**
 * «Правка Учебника» after one Digest: the Tutor's operations on the touched Entries, with one more
 * request when it needs more of them → Code Checks → (fix by checks)* → applied. When a Code Check
 * violation is left, code removes the wrong parts of the edit with the fewest and applies the rest
 * (ADR 0027). With nothing left the Textbook stays as it was.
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
    /** Workflow: remove the wrong parts of the edit; no model is called. */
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
    keepTrimmed: assign(({ event }) =>
      event.type === "TRIMMED" ? { edit: event.edit, skipped: event.skipped } : {},
    ),
    countCodeFix: assign(({ context }) => ({ codeFixes: context.codeFixes + 1 })),
  },
  guards: {
    canWiden: ({ context }) => !context.widened,
    checksPassed: ({ event }) => event.type === "CHECKED" && event.violations.length === 0,
    codeFixesLeft: ({ context }) => context.codeFixes < MAX_CODE_FIXES,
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
    trim: input.trim,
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
            description: "нужны Пункты, которых не было во входе: один повтор с ними",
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
            guard: "canTrim",
            target: "trimming",
            actions: ["keepViolations", "keepFewest", "takeFewest"],
            description: "правки кончились, нарушения остались",
          },
          { target: "rejected", description: "попытка начата до отсева неверных частей" },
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
