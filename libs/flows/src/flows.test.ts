// Seam 2: the Processing machines. Checked from outside: their graph (every state reachable, no
// dead ends, owner and title everywhere) and where their fallback paths lead.
import { describe, expect, it } from "vitest";
import type { AnyStateMachine, EventObject } from "xstate";
import { getShortestPaths } from "xstate/graph";
import {
  FLOWS,
  type FlowStep,
  MAX_ATTEMPTS,
  MAX_CODE_FIXES,
  type MaterialProcessingContext,
  type PersistedFlow,
  advanceFlow,
  flowGraph,
  isFinal,
  materialProcessing,
  sourceExtraction,
  startFlow,
  materialDigest,
  stopsHere,
  textbookEdit,
} from "./index.ts";

const draft = { about: "О прошедшем времени.", map: [], blocks: [], mistakes: [], words: [] };
const emptyEdit = {
  createTopics: [],
  createEntries: [],
  updateEntries: [],
  upsertAngles: [],
  removeAngles: [],
  links: [],
};
const factError = { kind: "факт" as const, quote: "…", fix: "Уберите пример." };

/** Inputs and the events worth trying in every state, per machine. */
const SIMULATION: Record<
  string,
  {
    input: unknown;
    events: EventObject[];
    /** Distinguishes states; needed where a counter would grow without end. */
    serializeState?: (state: { value: unknown; context: unknown }) => string;
  }
> = {
  [materialProcessing.id]: {
    input: { sourceIds: ["a", "b"], revisionRounds: 1 },
    events: [
      { type: "SOURCE_DONE", sourceId: "a", ok: true },
      { type: "SOURCE_DONE", sourceId: "a", ok: false },
      { type: "SOURCE_DONE", sourceId: "b", ok: true },
      { type: "SOURCE_DONE", sourceId: "b", ok: false },
      { type: "DIGEST_DONE" },
      { type: "TEXTBOOK_DONE", applied: true },
      { type: "MODEL_FAILED" },
      { type: "PROCESSING_BROKE" },
      { type: "AUTO_RETRY" },
      { type: "RETRY" },
      { type: "RETRY", sourceIds: ["a"] },
    ] as EventObject[],
  },
  [sourceExtraction.id]: {
    input: undefined,
    events: [
      { type: "CLAIM" },
      { type: "LEASE_EXPIRED" },
      { type: "SUCCEED" },
      { type: "FAIL" },
      { type: "RETRY" },
    ],
    // «Повторить» raises both counters; only the attempts since then matter to the machine.
    serializeState: ({ value, context }) => {
      const c = context as { attempts: number; attemptsBase: number };
      return `${String(value)}:${c.attempts - c.attemptsBase}`;
    },
  },
  [materialDigest.id]: {
    input: { revisionRounds: 1 },
    events: [
      { type: "DRAFTED", digest: draft },
      { type: "CHECKED", violations: [] },
      { type: "CHECKED", violations: ["Нет раздела «Примеры»."] },
      { type: "REVIEWED", passed: true, errors: [] },
      { type: "REVIEWED", passed: false, errors: [factError] },
      { type: "SAVED" },
      { type: "MODEL_FAILED" },
    ] as EventObject[],
  },
  [textbookEdit.id]: {
    input: { revisionRounds: 1 },
    events: [
      { type: "DRAFTED", edit: emptyEdit },
      { type: "NEEDS_ENTRIES", edit: emptyEdit, entries: ["E1"] },
      { type: "CHECKED", violations: [] },
      { type: "CHECKED", violations: ["Пункт длиннее 200 слов."] },
      { type: "REVIEWED", passed: true, errors: [] },
      { type: "REVIEWED", passed: false, errors: [factError] },
      { type: "SAVED", touched: ["Pretérito indefinido"] },
      { type: "MODEL_FAILED" },
    ] as EventObject[],
  },
};

/** States reachable over static edges from `from`. */
function reachable(edges: { from: string; to: string }[], from: string): Set<string> {
  const seen = new Set([from]);
  for (const id of seen) for (const e of edges) if (e.from === id) seen.add(e.to);
  return seen;
}

describe.each(FLOWS.map((f) => [f.title, f.machine] as const))("%s", (_, machine) => {
  const graph = flowGraph(machine);
  const finals = graph.nodes.filter((n) => n.final).map((n) => n.id);

  it("gives every state an owner and a title", () => {
    for (const node of graph.nodes) {
      expect(node.owner, node.id).toBeTruthy();
      expect(node.title.trim(), node.id).not.toBe("");
    }
  });

  it("reaches every state from the initial one", () => {
    const initial = graph.nodes.find((n) => n.initial)!.id;
    expect([...reachable(graph.edges, initial)].sort()).toEqual(
      graph.nodes.map((n) => n.id).sort(),
    );
  });

  it("has no dead ends: every state can still reach a final state", () => {
    for (const node of graph.nodes) {
      const ahead = reachable(graph.edges, node.id);
      expect(
        finals.some((f) => ahead.has(f)),
        `${machine.id}.${node.id}`,
      ).toBe(true);
    }
  });

  it("reaches every state when run with real events and context", () => {
    const { input, events, serializeState } = SIMULATION[machine.id]!;
    const paths = getShortestPaths(machine as AnyStateMachine, {
      input,
      events,
      limit: 10_000,
      ...(serializeState ? { serializeState: serializeState as never } : {}),
    });
    const values = new Set(paths.map((p) => String(p.state.value)));
    expect([...values].sort()).toEqual(graph.nodes.map((n) => n.id).sort());
  });
});

it("draws the same graphs as before (snapshot)", () => {
  expect(FLOWS.map((f) => ({ id: f.machine.id, graph: flowGraph(f.machine) }))).toMatchSnapshot();
});

/** Runs events through a machine the way the Workflow does: persisted snapshot in, step out. */
function run(machine: AnyStateMachine, start: FlowStep, events: Ev[]): FlowStep {
  return events.reduce(
    (step, event) => advanceFlow(machine, step.snapshot as PersistedFlow, event as never),
    start,
  );
}

/** An event of any of the machines, with its own fields. */
type Ev = EventObject & Record<string, unknown>;

const ctx = (step: FlowStep) => step.snapshot.context as MaterialProcessingContext;

describe("«Обработка материала»: fallback paths", () => {
  const start = () => startFlow(materialProcessing, { sourceIds: ["a", "b"], revisionRounds: 1 });

  const read: Ev[] = [
    { type: "SOURCE_DONE", sourceId: "a", ok: true },
    { type: "SOURCE_DONE", sourceId: "b", ok: true },
  ];

  it("goes on with the Sources that were read when some fail", () => {
    const step = run(materialProcessing, start(), [
      { type: "SOURCE_DONE", sourceId: "a", ok: false },
      { type: "SOURCE_DONE", sourceId: "b", ok: true },
    ]);
    expect(step.snapshot.value).toBe("digest");
  });

  it("fails with noSourceRead when none is read, and «Повторить» extracts them again", () => {
    const failed = run(materialProcessing, start(), [
      { type: "SOURCE_DONE", sourceId: "a", ok: false },
      { type: "SOURCE_DONE", sourceId: "b", ok: false },
    ]);
    expect(failed.snapshot.value).toBe("failed");
    expect(ctx(failed).failure).toBe("noSourceRead");
    expect(stopsHere(materialProcessing, failed.snapshot)).toBe(true);

    const retried = run(materialProcessing, failed, [{ type: "RETRY" }]);
    expect(retried.snapshot.value).toBe("extracting");
    expect(ctx(retried).awaiting.sort()).toEqual(["a", "b"]);
  });

  it("returns to the Digest after a model failure there and «Повторить», without re-extracting", () => {
    const failed = run(materialProcessing, start(), [
      { type: "SOURCE_DONE", sourceId: "a", ok: false },
      { type: "SOURCE_DONE", sourceId: "b", ok: true },
      { type: "MODEL_FAILED" },
    ]);
    expect(failed.snapshot.value).toBe("failed");
    expect(ctx(failed).failure).toBe("tutorUnavailable");
    expect(run(materialProcessing, failed, [{ type: "RETRY" }]).snapshot.value).toBe("digest");
    expect(
      run(materialProcessing, failed, [{ type: "RETRY", sourceIds: ["a"] }]).snapshot.value,
    ).toBe("digest");
  });

  describe("PROCESSING_BROKE: a step that kept failing outside the machine", () => {
    const states: [string, Ev[]][] = [
      ["extracting", []],
      ["digest", read],
    ];
    it.each(states)(
      "goes from %s to an automatic retry, then «Ошибка», and back there on «Повторить»",
      (state, path) => {
        const before = run(materialProcessing, start(), path);
        expect(before.snapshot.value).toBe(state);
        const broke = run(materialProcessing, before, [{ type: "PROCESSING_BROKE" }]);
        expect(broke.snapshot.value).toBe("retrying");
        expect(ctx(broke)).toMatchObject({ failure: "processingBroke", failedAt: state });
        const again = run(materialProcessing, broke, [
          { type: "AUTO_RETRY" },
          { type: "PROCESSING_BROKE" },
        ]);
        expect(again.snapshot.value).toBe("failed");
        expect(stopsHere(materialProcessing, again.snapshot)).toBe(true);
        expect(run(materialProcessing, again, [{ type: "RETRY" }]).snapshot.value).toBe(state);
      },
    );

    it("gets a fresh automatic retry after a step went through or after «Повторить»", () => {
      const afterStep = run(materialProcessing, start(), [
        { type: "PROCESSING_BROKE" },
        { type: "AUTO_RETRY" },
        ...read,
        { type: "PROCESSING_BROKE" },
      ]);
      expect(afterStep.snapshot.value).toBe("retrying");

      const afterLearner = run(materialProcessing, start(), [
        ...read,
        { type: "PROCESSING_BROKE" },
        { type: "AUTO_RETRY" },
        { type: "PROCESSING_BROKE" },
        { type: "RETRY" },
        { type: "PROCESSING_BROKE" },
      ]);
      expect(afterLearner.snapshot.value).toBe("retrying");
    });

    it("never retries a model failure by itself", () => {
      const failed = run(materialProcessing, start(), [...read, { type: "MODEL_FAILED" }]);
      expect(failed.snapshot.value).toBe("failed");
    });
  });

  describe("a Textbook edit that did not go in", () => {
    const textbook = () => run(materialProcessing, start(), [...read, { type: "DIGEST_DONE" }]);
    const notApplied: Ev = { type: "TEXTBOOK_DONE", applied: false };

    it.each([
      ["not accepted or the model failed", notApplied],
      ["a step broke", { type: "PROCESSING_BROKE" }],
    ] as [string, Ev][])(
      "retries by itself once, then waits for «Повторить» (%s)",
      (_, failure) => {
        const retrying = run(materialProcessing, textbook(), [failure]);
        expect(retrying.snapshot.value).toBe("textbookRetrying");
        const failed = run(materialProcessing, retrying, [{ type: "AUTO_RETRY" }, failure]);
        expect(failed.snapshot.value).toBe("textbookFailed");
        expect(stopsHere(materialProcessing, failed.snapshot)).toBe(true);

        // «Повторить» runs only the Textbook edit again, not the Digest.
        const again = run(materialProcessing, failed, [{ type: "RETRY" }]);
        expect(again.snapshot.value).toBe("textbook");
        const done = run(materialProcessing, again, [{ type: "TEXTBOOK_DONE", applied: true }]);
        expect(done.snapshot.value).toBe("done");
        expect(ctx(done).textbook).toBe("done");
      },
    );

    it("gets a fresh automatic retry after «Повторить»", () => {
      const step = run(materialProcessing, textbook(), [
        notApplied,
        { type: "AUTO_RETRY" },
        notApplied,
        { type: "RETRY" },
        notApplied,
      ]);
      expect(step.snapshot.value).toBe("textbookRetrying");
    });
  });

  it("finishes in «Конспект готов» on the happy path, after the Textbook edit", () => {
    const digested = run(materialProcessing, start(), [...read, { type: "DIGEST_DONE" }]);
    expect(digested.snapshot.value).toBe("textbook");
    const step = run(materialProcessing, digested, [{ type: "TEXTBOOK_DONE", applied: true }]);
    expect(step.snapshot.value).toBe("done");
    expect(isFinal(step.snapshot)).toBe(true);
  });
});

describe("«Извлечение исходника»: fallback paths", () => {
  it(`fails after ${MAX_ATTEMPTS} expired leases and gets fresh attempts on «Повторить»`, () => {
    const lease: Ev[] = [{ type: "CLAIM" }, { type: "LEASE_EXPIRED" }];
    const failed = run(
      sourceExtraction,
      startFlow(sourceExtraction, undefined as never),
      Array.from({ length: MAX_ATTEMPTS }, () => lease).flat(),
    );
    expect(failed.snapshot.value).toBe("failed");

    const retried = run(sourceExtraction, failed, [{ type: "RETRY" }, ...lease]);
    expect(retried.snapshot.value).toBe("queued");
  });

  it("fails at once when the worker reports a failure", () => {
    const step = run(sourceExtraction, startFlow(sourceExtraction, undefined as never), [
      { type: "CLAIM" },
      { type: "FAIL" },
    ]);
    expect(step.snapshot.value).toBe("failed");
  });
});

describe("«Конспект»: fallback paths", () => {
  const start = () => startFlow(materialDigest, { revisionRounds: 1 });
  const drafted = { type: "DRAFTED", digest: draft };
  const violated = { type: "CHECKED", violations: ["Нет раздела «Примеры»."] };

  it(`sends remaining violations to review after ${MAX_CODE_FIXES} fixes by code`, () => {
    const step = run(materialDigest, start(), [
      drafted,
      ...Array.from({ length: MAX_CODE_FIXES }, () => [violated, drafted]).flat(),
      violated,
    ]);
    expect(step.snapshot.value).toBe("reviewing");
  });

  it("revises once after a Methodologist error, then saves when rounds run out", () => {
    const clean = { type: "CHECKED", violations: [] };
    const wrong = { type: "REVIEWED", passed: false, errors: [factError] };
    const revising = run(materialDigest, start(), [drafted, clean, wrong]);
    expect(revising.snapshot.value).toBe("revising");
    const saving = run(materialDigest, revising, [drafted, clean, wrong]);
    expect(saving.snapshot.value).toBe("saving");
    expect(run(materialDigest, saving, [{ type: "SAVED" }]).snapshot.value).toBe("saved");
  });

  it("fails when the model is unavailable", () => {
    expect(run(materialDigest, start(), [{ type: "MODEL_FAILED" }]).snapshot.value).toBe("failed");
  });
});

describe("«Правка Учебника»: fallback paths", () => {
  const start = () => startFlow(textbookEdit, { revisionRounds: 1 });
  const drafted = { type: "DRAFTED", edit: emptyEdit };
  const clean = { type: "CHECKED", violations: [] };
  const violated = { type: "CHECKED", violations: ["Пункт длиннее 200 слов."] };
  const accepted = { type: "REVIEWED", passed: true, errors: [] };
  const notAccepted = { type: "REVIEWED", passed: false, errors: [factError] };

  it("asks once more with the Entries it changed unseen, then goes on", () => {
    const needs = { type: "NEEDS_ENTRIES", edit: emptyEdit, entries: ["id-1"] };
    const widened = run(textbookEdit, start(), [needs]);
    expect(widened.snapshot.value).toBe("drafting");
    expect(widened.snapshot.context).toMatchObject({ extraEntries: ["id-1"], widened: true });
    expect(run(textbookEdit, widened, [needs]).snapshot.value).toBe("codeChecks");
  });

  it(`sends remaining violations to review after ${MAX_CODE_FIXES} fixes by code`, () => {
    const step = run(textbookEdit, start(), [
      drafted,
      ...Array.from({ length: MAX_CODE_FIXES }, () => [violated, drafted]).flat(),
      violated,
    ]);
    expect(step.snapshot.value).toBe("reviewing");
  });

  it("does not apply an edit with Code Check violations left, even if the Methodologist passes it", () => {
    const step = run(textbookEdit, start(), [
      drafted,
      ...Array.from({ length: MAX_CODE_FIXES }, () => [violated, drafted]).flat(),
      violated,
      accepted,
    ]);
    expect(step.snapshot.value).toBe("revising");
  });

  it("refuses to apply an edit not accepted after the revision round", () => {
    const step = run(textbookEdit, start(), [
      drafted,
      clean,
      notAccepted,
      drafted,
      clean,
      notAccepted,
    ]);
    expect(step.snapshot.value).toBe("rejected");
    expect(isFinal(step.snapshot)).toBe(true);
  });

  it("applies an accepted edit", () => {
    const saving = run(textbookEdit, start(), [drafted, clean, accepted]);
    expect(saving.snapshot.value).toBe("saving");
    expect(run(textbookEdit, saving, [{ type: "SAVED", touched: [] }]).snapshot.value).toBe(
      "saved",
    );
  });

  it("fails when the model is unavailable", () => {
    expect(run(textbookEdit, start(), [{ type: "MODEL_FAILED" }]).snapshot.value).toBe("failed");
    expect(
      run(textbookEdit, start(), [drafted, clean, { type: "MODEL_FAILED" }]).snapshot.value,
    ).toBe("failed");
  });
});
