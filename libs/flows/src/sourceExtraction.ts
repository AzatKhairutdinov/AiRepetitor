import { assign, setup } from "xstate";
import { type StateMeta, WAITS_FOR_LEARNER } from "./meta.ts";

export const SOURCE_EXTRACTION_VERSION = 3;

/** A Source gets this many leases; one more expiry fails it. */
export const MAX_ATTEMPTS = 3;

export interface SourceExtractionContext {
  /** Leases so far, never reset, so a late `complete` from an old attempt stays recognisable. */
  attempts: number;
  /** `attempts` when «Повторить» last sent the Source back; leases count from here. */
  attemptsBase: number;
}

export type SourceExtractionEvent =
  | { type: "CLAIM" }
  | { type: "LEASE_EXPIRED" }
  | { type: "SUCCEED" }
  | { type: "FAIL" }
  /** «Повторить» from the Learner: the Source goes back to the queue with fresh attempts. */
  | { type: "RETRY" }
  /** «Сделать заново»: a Source that was read goes back to the queue with fresh attempts. */
  | { type: "READ_AGAIN" }
  /** The original file is deleted, so a Source that was read cannot be read again. */
  | { type: "ORIGINAL_DELETED" };

/** «Извлечение исходника»: one worker job, from the queue to a Source text or an error. */
export const sourceExtraction = setup({
  types: {} as { context: SourceExtractionContext; events: SourceExtractionEvent },
  actions: {
    countAttempt: assign(({ context }) => ({ attempts: context.attempts + 1 })),
    freshAttempts: assign(({ context }) => ({ attemptsBase: context.attempts })),
  },
  guards: {
    attemptsLeft: ({ context }) => context.attempts - context.attemptsBase < MAX_ATTEMPTS,
  },
}).createMachine({
  id: "sourceExtraction",
  initial: "queued",
  context: { attempts: 0, attemptsBase: 0 },
  states: {
    queued: {
      meta: { owner: "system", title: "В очереди" } satisfies StateMeta,
      on: { CLAIM: { target: "leased", actions: "countAttempt" } },
    },
    leased: {
      meta: { owner: "worker", title: "Извлекается" } satisfies StateMeta,
      on: {
        SUCCEED: "extracted",
        FAIL: "failed",
        LEASE_EXPIRED: [
          { guard: "attemptsLeft", target: "queued", description: "аренда истекла" },
          { target: "failed", description: `аренда истекла ${MAX_ATTEMPTS} раза` },
        ],
      },
    },
    extracted: {
      meta: { owner: "worker", title: "Текст извлечён" } satisfies StateMeta,
      on: {
        READ_AGAIN: { target: "queued", actions: "freshAttempts", description: "«Сделать заново»" },
        ORIGINAL_DELETED: { target: "closed", description: "оригинал удалён" },
      },
    },
    failed: {
      // Not final: the Source waits here for «Повторить» from the Learner.
      tags: [WAITS_FOR_LEARNER],
      meta: { owner: "worker", title: "Ошибка, кнопка «Повторить»" } satisfies StateMeta,
      on: {
        RETRY: { target: "queued", actions: "freshAttempts", description: "«Повторить»" },
      },
    },
    closed: {
      type: "final",
      meta: { owner: "system", title: "Прочитан, оригинал удалён" } satisfies StateMeta,
    },
  },
});
