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
  type MaterialDigestContext,
  type MaterialProcessingContext,
  type TextbookEditContext,
  type PersistedFlow,
  advanceFlow,
  errorScore,
  flowGraph,
  isFinal,
  materialProcessing,
  parseWeights,
  pickBest,
  rebuildProcessing,
  sourceExtraction,
  startFlow,
  materialDigest,
  stopsHere,
  textbookEdit,
} from "./index.ts";

/** Weights in the shape of content/weights.yaml (the file itself is tested in scripts/). */
const PLAYBOOK_WEIGHTS = {
  digest: { факт: 5, пропуск: 5, шаблон: 2, "простой русский": 1, codeViolation: 1 },
  textbook: {
    добавлено: 5,
    "слиты ракурсы": 3,
    дубль: 2,
    факт: 5,
    "простой русский": 1,
    codeViolation: 1,
  },
};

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
    /** A state may be reached from one of them only. */
    inputs: unknown[];
    events: EventObject[];
    /** Distinguishes states; needed where a counter would grow without end. */
    serializeState?: (state: { value: unknown; context: unknown }) => string;
  }
> = {
  [materialProcessing.id]: {
    inputs: [
      { sourceIds: ["a", "b"], revisionRounds: 1 },
      // «Сделать заново»: a redo of a full and of a thin «Конспект».
      ...[true, false].map((fullBefore) => ({
        sourceIds: ["a", "b"],
        revisionRounds: 1,
        redo: { readBefore: ["a"], fullBefore },
      })),
    ],
    events: [
      { type: "SOURCE_DONE", sourceId: "a", ok: true },
      { type: "SOURCE_DONE", sourceId: "a", ok: false },
      { type: "SOURCE_DONE", sourceId: "b", ok: true },
      { type: "SOURCE_DONE", sourceId: "b", ok: false },
      { type: "JUDGED", fit: 1, skippedFiles: [] },
      { type: "JUDGED", fit: 0, skippedFiles: [] },
      { type: "ANALYZE_ANYWAY" },
      { type: "DIGEST_DONE" },
      { type: "DIGEST_DONE", retelling: true },
      { type: "NO_LANGUAGE" },
      { type: "WORDS_DONE", words: [] },
      { type: "WORDS_SAVED" },
      { type: "TEXTBOOK_DONE", applied: true },
      { type: "MODEL_FAILED" },
      { type: "PROCESSING_BROKE" },
      { type: "AUTO_RETRY" },
      { type: "RETRY" },
      { type: "RETRY", sourceIds: ["a"] },
    ] as EventObject[],
  },
  [sourceExtraction.id]: {
    inputs: [undefined],
    events: [
      { type: "CLAIM" },
      { type: "LEASE_EXPIRED" },
      { type: "SUCCEED" },
      { type: "FAIL" },
      { type: "RETRY" },
      { type: "READ_AGAIN" },
      { type: "ORIGINAL_DELETED" },
    ],
    // «Повторить» raises both counters; only the attempts since then matter to the machine.
    serializeState: ({ value, context }) => {
      const c = context as { attempts: number; attemptsBase: number };
      return `${String(value)}:${c.attempts - c.attemptsBase}`;
    },
  },
  [materialDigest.id]: {
    inputs: [false, true].map((forced) => ({ revisionRounds: 1, forced })),
    events: [
      { type: "DRAFTED", digest: draft },
      { type: "CHECKED", violations: [] },
      { type: "CHECKED", violations: ["Нет раздела «Примеры»."] },
      { type: "REVIEWED", passed: true, errors: [] },
      { type: "REVIEWED", passed: false, errors: [factError] },
      { type: "REVIEWED", passed: true, errors: [], noLanguage: true },
      { type: "SAVED", pickedRound: 0, lastRound: 1 },
      { type: "MODEL_FAILED" },
    ] as EventObject[],
  },
  [textbookEdit.id]: {
    inputs: [{ revisionRounds: 1, trim: true }],
    events: [
      { type: "DRAFTED", edit: emptyEdit },
      { type: "NEEDS_ENTRIES", edit: emptyEdit, entries: ["E1"] },
      { type: "CHECKED", violations: [] },
      { type: "CHECKED", violations: ["Пункт длиннее 200 слов."] },
      { type: "REVIEWED", passed: true, errors: [] },
      { type: "REVIEWED", passed: false, errors: [factError] },
      { type: "TRIMMED", edit: emptyEdit, skipped: ["traer"], empty: false },
      { type: "TRIMMED", edit: emptyEdit, skipped: [], empty: true },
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
    const { inputs, events, serializeState } = SIMULATION[machine.id]!;
    const paths = inputs.flatMap((input) =>
      getShortestPaths(machine as AnyStateMachine, {
        input,
        events,
        limit: 10_000,
        ...(serializeState ? { serializeState: serializeState as never } : {}),
      }),
    );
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
  const judged = (fit: number): Ev => ({ type: "JUDGED", fit, skippedFiles: [] });
  /** Both Sources read, and the check of the files passed. */
  const checked: Ev[] = [...read, judged(2)];
  const words = [{ word: "pedir", translation: "просить" }];
  const collected: Ev = { type: "WORDS_DONE", words };
  /** The Digest is written and the words of the lesson are collected. */
  const worded: Ev[] = [...checked, { type: "DIGEST_DONE" }, collected];

  it("goes on with the Sources that were read when some fail", () => {
    const step = run(materialProcessing, start(), [
      { type: "SOURCE_DONE", sourceId: "a", ok: false },
      { type: "SOURCE_DONE", sourceId: "b", ok: true },
    ]);
    expect(step.snapshot.value).toBe("relevance");
  });

  it("checks the files that were read, then writes the Digest when at least one fits", () => {
    const checking = run(materialProcessing, start(), read);
    expect(checking.snapshot.value).toBe("relevance");
    expect(checking.actions.map((a) => a.type)).toEqual(["judgeFiles"]);
    expect(run(materialProcessing, checking, [judged(1)]).snapshot.value).toBe("digest");
  });

  it("writes no Digest when no file fits, and waits for the Learner without failing", () => {
    const none = run(materialProcessing, start(), [...read, judged(0)]);
    expect(none.snapshot.value).toBe("noLanguage");
    expect(none.actions).toEqual([]);
    expect(ctx(none)).toMatchObject({ failure: null, forced: false });
    expect(stopsHere(materialProcessing, none.snapshot)).toBe(true);
    // Not a failure: «Повторить» does nothing here.
    expect(run(materialProcessing, none, [{ type: "RETRY" }]).snapshot.value).toBe("noLanguage");
  });

  it("writes the Digest with no second check on «Всё равно разобрать», and keeps it on a retry", () => {
    const forced = run(materialProcessing, start(), [
      ...read,
      judged(0),
      { type: "ANALYZE_ANYWAY" },
    ]);
    expect(forced.snapshot.value).toBe("digest");
    expect(forced.actions.map((a) => a.type)).toEqual(["writeDigest"]);
    expect(ctx(forced).forced).toBe(true);

    const retried = run(materialProcessing, forced, [{ type: "MODEL_FAILED" }, { type: "RETRY" }]);
    expect(retried.snapshot.value).toBe("digest");
    expect(ctx(retried).forced).toBe(true);
  });

  it("waits the same way when the Methodologist finds nothing about the language", () => {
    const none = run(materialProcessing, start(), [...checked, { type: "NO_LANGUAGE" }]);
    expect(none.snapshot.value).toBe("noLanguage");
    expect(none.actions).toEqual([]);
    expect(ctx(none)).toMatchObject({ failure: null, forced: false });
    expect(stopsHere(materialProcessing, none.snapshot)).toBe(true);

    const forced = run(materialProcessing, none, [{ type: "ANALYZE_ANYWAY" }]);
    expect(forced.snapshot.value).toBe("digest");
    expect(ctx(forced).forced).toBe(true);
  });

  it("finishes after a retelling with no Textbook edit", () => {
    const step = run(materialProcessing, start(), [
      ...read,
      judged(0),
      { type: "ANALYZE_ANYWAY" },
      { type: "DIGEST_DONE", retelling: true },
    ]);
    expect(step.snapshot.value).toBe("done");
    expect(step.actions).toEqual([]);
    expect(ctx(step).textbook).toBeNull();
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
      judged(1),
      { type: "MODEL_FAILED" },
    ]);
    expect(failed.snapshot.value).toBe("failed");
    expect(ctx(failed).failure).toBe("tutorUnavailable");
    expect(run(materialProcessing, failed, [{ type: "RETRY" }]).snapshot.value).toBe("digest");
    expect(
      run(materialProcessing, failed, [{ type: "RETRY", sourceIds: ["a"] }]).snapshot.value,
    ).toBe("digest");
  });

  it("stops at the check of the files after a model failure, and «Повторить» checks again", () => {
    const failed = run(materialProcessing, start(), [...read, { type: "MODEL_FAILED" }]);
    expect(failed.snapshot.value).toBe("failed");
    expect(ctx(failed)).toMatchObject({ failure: "tutorUnavailable", failedAt: "relevance" });
    const retried = run(materialProcessing, failed, [{ type: "RETRY" }]);
    expect(retried.snapshot.value).toBe("relevance");
    expect(retried.actions.map((a) => a.type)).toContain("judgeFiles");
  });

  describe("PROCESSING_BROKE: a step that kept failing outside the machine", () => {
    const states: [string, Ev[]][] = [
      ["extracting", []],
      ["relevance", read],
      ["digest", checked],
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

    it("never reads a failed Source again once the check of the files has started", () => {
      const failed = run(materialProcessing, start(), [
        { type: "SOURCE_DONE", sourceId: "a", ok: false },
        { type: "SOURCE_DONE", sourceId: "b", ok: true },
        { type: "PROCESSING_BROKE" },
        { type: "AUTO_RETRY" },
        { type: "PROCESSING_BROKE" },
      ]);
      const retried = run(materialProcessing, failed, [{ type: "RETRY", sourceIds: ["a"] }]);
      expect(retried.snapshot.value).toBe("relevance");
      expect(ctx(retried).failed).toEqual(["a"]);
    });

    it("gets a fresh automatic retry after a step went through or after «Повторить»", () => {
      const afterStep = run(materialProcessing, start(), [
        { type: "PROCESSING_BROKE" },
        { type: "AUTO_RETRY" },
        ...read,
        { type: "PROCESSING_BROKE" },
      ]);
      expect(afterStep.snapshot.value).toBe("retrying");

      const afterCheck = run(materialProcessing, start(), [
        ...read,
        { type: "PROCESSING_BROKE" },
        { type: "AUTO_RETRY" },
        judged(2),
        { type: "PROCESSING_BROKE" },
      ]);
      expect(afterCheck.snapshot.value).toBe("retrying");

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
      const failed = run(materialProcessing, start(), [...checked, { type: "MODEL_FAILED" }]);
      expect(failed.snapshot.value).toBe("failed");
    });
  });

  describe("the words of the lesson", () => {
    const digested = () => run(materialProcessing, start(), [...checked, { type: "DIGEST_DONE" }]);
    const applied: Ev = { type: "TEXTBOOK_DONE", applied: true };
    const broke: Ev = { type: "PROCESSING_BROKE" };
    /** The word step failed, the Textbook went on without it and is done. */
    const notTaken = () => run(materialProcessing, digested(), [{ type: "MODEL_FAILED" }, applied]);

    it("are collected after the Digest is shown, and go on with the Textbook edit", () => {
      expect(digested().snapshot.value).toBe("words");
      expect(digested().actions.map((a) => a.type)).toEqual(["showDigest", "collectWords"]);
      const textbook = run(materialProcessing, digested(), [collected]);
      expect(textbook.snapshot.value).toBe("textbook");
      expect(ctx(textbook)).toMatchObject({ words, wordsFailed: false });
    });

    it("that were not taken leave the Textbook to be done, then wait for «Повторить»", () => {
      const waiting = notTaken();
      expect(waiting.snapshot.value).toBe("wordsFailed");
      expect(stopsHere(materialProcessing, waiting.snapshot)).toBe(true);
      expect(ctx(waiting)).toMatchObject({ textbook: "done", words: null, wordsFailed: true });

      // «Повторить» runs only the word step, not the Digest or the Textbook edit.
      const again = run(materialProcessing, waiting, [{ type: "RETRY" }]);
      expect(again.snapshot.value).toBe("wordsAgain");
      expect(again.actions.map((a) => a.type)).toEqual(["collectWords"]);
      const saving = run(materialProcessing, again, [collected]);
      expect(saving.snapshot.value).toBe("wordsSaving");
      expect(saving.actions.map((a) => a.type)).toEqual(["saveWords"]);
      const done = run(materialProcessing, saving, [{ type: "WORDS_SAVED" }]);
      expect(done.snapshot.value).toBe("done");
      expect(ctx(done)).toMatchObject({ textbook: "done", wordsFailed: false });
    });

    it("wait for «Повторить» again when the model fails again", () => {
      const failed = run(materialProcessing, notTaken(), [
        { type: "RETRY" },
        { type: "MODEL_FAILED" },
      ]);
      expect(failed.snapshot.value).toBe("wordsFailed");
    });

    it("are tried once more by themselves after a broken step, then left", () => {
      const retrying = run(materialProcessing, digested(), [broke]);
      expect(retrying.snapshot.value).toBe("wordsRetrying");
      const left = run(materialProcessing, retrying, [{ type: "AUTO_RETRY" }, broke]);
      expect(left.snapshot.value).toBe("textbook");
      expect(ctx(left)).toMatchObject({ words: null, wordsFailed: true, autoRetries: 0 });
    });

    it.each([
      ["collecting", [] as Ev[], "wordsAgain"],
      ["saving", [collected], "wordsSaving"],
    ] as [string, Ev[], string][])(
      "after «Повторить», a broken step of %s is retried from there",
      (_, path, state) => {
        const before = run(materialProcessing, notTaken(), [{ type: "RETRY" }, ...path]);
        const retrying = run(materialProcessing, before, [broke]);
        expect(retrying.snapshot.value).toBe("wordsRetrying");
        const again = run(materialProcessing, retrying, [{ type: "AUTO_RETRY" }]);
        expect(again.snapshot.value).toBe(state);
        expect(run(materialProcessing, again, [broke]).snapshot.value).toBe("wordsFailed");
      },
    );

    it("that were not taken are asked for again after the Textbook's own «Повторить»", () => {
      const notApplied: Ev = { type: "TEXTBOOK_DONE", applied: false };
      const step = run(materialProcessing, digested(), [
        { type: "MODEL_FAILED" },
        notApplied,
        { type: "AUTO_RETRY" },
        notApplied,
        { type: "RETRY" },
        applied,
      ]);
      expect(step.snapshot.value).toBe("wordsFailed");
    });
  });

  describe("a Textbook edit that did not go in", () => {
    const textbook = () => run(materialProcessing, start(), worded);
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
    const digested = run(materialProcessing, start(), worded);
    expect(digested.snapshot.value).toBe("textbook");
    const step = run(materialProcessing, digested, [{ type: "TEXTBOOK_DONE", applied: true }]);
    expect(step.snapshot.value).toBe("done");
    expect(isFinal(step.snapshot)).toBe(true);
  });
});

describe("«Обработка материала»: «Сделать заново»", () => {
  const redo = { readBefore: ["a"], fullBefore: true };
  const start = (over: { forced?: boolean; fullBefore?: boolean } = {}) =>
    startFlow(materialProcessing, {
      sourceIds: ["a", "b"],
      revisionRounds: 1,
      forced: over.forced,
      redo: { ...redo, fullBefore: over.fullBefore ?? true },
    });
  const read = (a: boolean, b = true): Ev[] => [
    { type: "SOURCE_DONE", sourceId: "a", ok: a },
    { type: "SOURCE_DONE", sourceId: "b", ok: b },
  ];
  const judged: Ev = { type: "JUDGED", fit: 1, skippedFiles: [] };
  const checked: Ev[] = [...read(true), judged];
  const collected: Ev = { type: "WORDS_DONE", words: [] };
  const broke: Ev = { type: "PROCESSING_BROKE" };
  const retry: Ev = { type: "RETRY" };
  const notApplied: Ev = { type: "TEXTBOOK_DONE", applied: false };

  it("never shows the new Digest on its own: the words step only collects the words", () => {
    const step = run(materialProcessing, start(), [...checked, { type: "DIGEST_DONE" }]);
    expect(step.snapshot.value).toBe("words");
    expect(step.actions.map((a) => a.type)).toEqual(["collectWords"]);
    const done = run(materialProcessing, step, [
      collected,
      { type: "TEXTBOOK_DONE", applied: true },
    ]);
    expect(done.snapshot.value).toBe("done");
  });

  it("fails as weaker when a file that was read before cannot be read, and reads it again", () => {
    const failed = run(materialProcessing, start(), read(false));
    expect(failed.snapshot.value).toBe("failed");
    expect(ctx(failed)).toMatchObject({ failure: "weakerResult", failedAt: null });
    const retried = run(materialProcessing, failed, [retry]);
    expect(retried.snapshot.value).toBe("extracting");
    expect(ctx(retried).awaiting).toEqual(["a"]);
    // A file that was not read before does not make the result weaker.
    expect(run(materialProcessing, start(), read(true, false)).snapshot.value).toBe("relevance");
  });

  it("keeps «Всё равно разобрать»: no check of the files", () => {
    const step = run(materialProcessing, start({ forced: true }), read(true));
    expect(step.snapshot.value).toBe("digest");
    expect(step.actions.map((a) => a.type)).toEqual(["writeDigest"]);
  });

  const weaker: [string, Ev[], string][] = [
    [
      "no file fits the language",
      [...read(true), { type: "JUDGED", fit: 0, skippedFiles: [] }],
      "relevance",
    ],
    ["there is nothing about the language", [...checked, { type: "NO_LANGUAGE" }], "digest"],
    [
      "a full Digest would become a retelling",
      [...checked, { type: "DIGEST_DONE", retelling: true }],
      "digest",
    ],
    [
      "the words are not taken",
      [...checked, { type: "DIGEST_DONE" }, { type: "MODEL_FAILED" }],
      "words",
    ],
    [
      "the word step keeps breaking",
      [...checked, { type: "DIGEST_DONE" }, broke, { type: "AUTO_RETRY" }, broke],
      "words",
    ],
  ];
  it.each(weaker)("fails as weaker when %s, and goes on there on «Повторить»", (_, path, at) => {
    const failed = run(materialProcessing, start(), path);
    expect(failed.snapshot.value).toBe("failed");
    expect(ctx(failed)).toMatchObject({ failure: "weakerResult", failedAt: at });
    expect(run(materialProcessing, failed, [retry]).snapshot.value).toBe(at);
  });

  it("takes a retelling in place of a retelling", () => {
    const step = run(materialProcessing, start({ fullBefore: false }), [
      ...checked,
      { type: "DIGEST_DONE", retelling: true },
    ]);
    expect(step.snapshot.value).toBe("done");
  });

  it("fails when the Textbook edit does not go in, and keeps the words for «Повторить»", () => {
    const words = [{ word: "pedir", translation: "просить" }];
    const failed = run(materialProcessing, start(), [
      ...checked,
      { type: "DIGEST_DONE" },
      { type: "WORDS_DONE", words },
      notApplied,
      { type: "AUTO_RETRY" },
      notApplied,
    ]);
    expect(failed.snapshot.value).toBe("failed");
    expect(ctx(failed)).toMatchObject({ failure: "processingBroke", failedAt: "textbook" });
    const retried = run(materialProcessing, failed, [retry]);
    expect(retried.snapshot.value).toBe("textbook");
    expect(retried.actions.map((a) => a.type)).toEqual(["editTextbook"]);
    expect(ctx(retried).words).toEqual(words);
  });

  it("is rebuilt from facts as a redo, never past a file that was read before", () => {
    const facts = { sourceIds: ["a", "b"], revisionRounds: 1, forced: false, redo };
    const going = rebuildProcessing({ ...facts, read: ["a"], failed: ["b"], digestShown: false });
    expect(going.value).toBe("relevance");
    expect(going.context).toMatchObject({ redo });
    const lost = rebuildProcessing({ ...facts, read: ["b"], failed: ["a"], digestShown: false });
    expect(lost.value).toBe("failed");
    expect(lost.context).toMatchObject({ failure: "weakerResult" });
  });
});

describe("«Обработка материала»: rebuilt from facts", () => {
  const facts = { sourceIds: ["a", "b", "c"], revisionRounds: 2, forced: false };

  it("goes on in the words of the lesson when the Digest is shown, with a Source that never finished as failed", () => {
    const rebuilt = rebuildProcessing({
      ...facts,
      read: ["a"],
      failed: ["b"],
      digestShown: true,
    });
    expect(rebuilt.value).toBe("words");
    expect(rebuilt.context).toEqual({
      awaiting: [],
      extracted: ["a"],
      failed: ["b", "c"],
      revisionRounds: 2,
      failure: null,
      failedAt: null,
      textbook: null,
      words: null,
      wordsFailed: false,
      autoRetries: 0,
      forced: false,
      redo: null,
    });
  });

  it("goes on in the check of the files with the Sources that were read when none waits", () => {
    const rebuilt = rebuildProcessing({
      ...facts,
      read: ["c", "a"],
      failed: ["b"],
      digestShown: false,
    });
    expect(rebuilt.value).toBe("relevance");
    expect(rebuilt.context).toMatchObject({ awaiting: [], extracted: ["a", "c"], failed: ["b"] });
  });

  it("goes on in the Digest with no check after «Всё равно разобрать»", () => {
    const rebuilt = rebuildProcessing({
      ...facts,
      forced: true,
      read: ["a", "b", "c"],
      failed: [],
      digestShown: false,
    });
    expect(rebuilt.value).toBe("digest");
    expect(rebuilt.context).toMatchObject({ forced: true, extracted: ["a", "b", "c"] });
  });

  it("goes on in the reading with the Sources that wait, even when some were read", () => {
    const rebuilt = rebuildProcessing({ ...facts, read: ["a"], failed: [], digestShown: false });
    expect(rebuilt.value).toBe("extracting");
    expect(rebuilt.context).toMatchObject({ awaiting: ["b", "c"], extracted: ["a"], failed: [] });
  });

  it("fails with noSourceRead when none was read, and «Повторить» reads them all again", () => {
    const rebuilt = rebuildProcessing({
      ...facts,
      read: [],
      failed: ["a", "b", "c"],
      digestShown: false,
    });
    expect(rebuilt.value).toBe("failed");
    expect(rebuilt.context).toMatchObject({ failure: "noSourceRead", failed: ["a", "b", "c"] });
    expect(stopsHere(materialProcessing, rebuilt)).toBe(true);
    const retried = advanceFlow(materialProcessing, rebuilt, { type: "RETRY" });
    expect(retried.snapshot.value).toBe("extracting");
    expect(ctx(retried).awaiting).toEqual(["a", "b", "c"]);
  });

  it("builds a snapshot the machine goes on from", () => {
    const rebuilt = rebuildProcessing({
      ...facts,
      read: ["a"],
      failed: ["b", "c"],
      digestShown: false,
    });
    const checked = advanceFlow(materialProcessing, rebuilt, {
      type: "JUDGED",
      fit: 1,
      skippedFiles: [],
    });
    expect(
      advanceFlow(materialProcessing, checked.snapshot, { type: "DIGEST_DONE" }).snapshot.value,
    ).toBe("words");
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

  it("reads a Source again for «Сделать заново», until its original is deleted", () => {
    const read = run(sourceExtraction, startFlow(sourceExtraction, undefined as never), [
      { type: "CLAIM" },
      { type: "SUCCEED" },
    ]);
    const again = run(sourceExtraction, read, [{ type: "READ_AGAIN" }]);
    expect(again.snapshot.value).toBe("queued");
    // The attempts go on counting, with a fresh set of them.
    expect(again.snapshot.context).toEqual({ attempts: 1, attemptsBase: 1 });
    const gone = run(sourceExtraction, read, [{ type: "ORIGINAL_DELETED" }]);
    expect(gone.snapshot.value).toBe("closed");
    expect(isFinal(gone.snapshot)).toBe(true);
  });

  it("fails at once when the worker reports a failure", () => {
    const step = run(sourceExtraction, startFlow(sourceExtraction, undefined as never), [
      { type: "CLAIM" },
      { type: "FAIL" },
    ]);
    expect(step.snapshot.value).toBe("failed");
  });
});

describe("Error weights", () => {
  it("accepts a table where every error kind of each flow has a non-negative whole number", () => {
    expect(parseWeights(PLAYBOOK_WEIGHTS)).toEqual(PLAYBOOK_WEIGHTS);
    expect(
      parseWeights({
        digest: { ...PLAYBOOK_WEIGHTS.digest, шаблон: 0 },
        textbook: PLAYBOOK_WEIGHTS.textbook,
      }).digest["шаблон"],
    ).toBe(0);
  });

  it("refuses a table without a kind, with a negative or a fractional weight", () => {
    const withoutFact = { ...PLAYBOOK_WEIGHTS.digest, факт: undefined };
    expect(() => parseWeights({ ...PLAYBOOK_WEIGHTS, digest: withoutFact })).toThrow("факт");
    const negative = { ...PLAYBOOK_WEIGHTS.textbook, дубль: -1 };
    expect(() => parseWeights({ ...PLAYBOOK_WEIGHTS, textbook: negative })).toThrow("дубль");
    const half = { ...PLAYBOOK_WEIGHTS.textbook, дубль: 1.5 };
    expect(() => parseWeights({ ...PLAYBOOK_WEIGHTS, textbook: half })).toThrow("дубль");
    expect(() => parseWeights({ digest: PLAYBOOK_WEIGHTS.digest })).toThrow("textbook");
  });

  it("weighs a wrong fact and a gap above a template or style error", () => {
    const w = PLAYBOOK_WEIGHTS.digest;
    expect(w["факт"]).toBeGreaterThan(w["шаблон"]!);
    expect(w["пропуск"]).toBeGreaterThan(w["шаблон"]!);
    expect(w["шаблон"]).toBeGreaterThan(w["простой русский"]!);
  });

  it("adds the weight of each error and of each Code Check violation left", () => {
    const w = { факт: 5, шаблон: 2, codeViolation: 1 };
    expect(errorScore([], 0, w)).toBe(0);
    expect(errorScore([{ kind: "факт" }, { kind: "шаблон" }, { kind: "факт" }], 2, w)).toBe(14);
  });

  it("throws on a kind that has no weight", () => {
    expect(() => errorScore([{ kind: "дубль" }], 0, { codeViolation: 1 })).toThrow("дубль");
  });
});

describe("Picking the best version", () => {
  it("takes the lowest score, and on a tie the later round", () => {
    expect(
      pickBest([
        { round: 0, score: 3 },
        { round: 1, score: 5 },
      ]),
    ).toMatchObject({ round: 0 });
    expect(
      pickBest([
        { round: 0, score: 3 },
        { round: 1, score: 3 },
      ]),
    ).toMatchObject({ round: 1 });
    expect(
      pickBest([
        { round: 1, score: 3 },
        { round: 0, score: 3 },
      ]),
    ).toMatchObject({ round: 1 });
    expect(pickBest([])).toBeNull();
  });

  it("takes an accepted version over a later one that is not accepted and scores lower", () => {
    const versions = [
      { round: 0, score: 4, accepted: true },
      { round: 1, score: 1, accepted: false },
    ];
    expect(pickBest(versions, { acceptedOnly: true })).toMatchObject({ round: 0 });
    expect(pickBest(versions)).toMatchObject({ round: 1 });
  });

  it("takes the accepted version with the lowest score, not the later one with a higher score", () => {
    const versions = [
      { round: 0, score: 2, accepted: true },
      { round: 1, score: 6, accepted: true },
    ];
    expect(pickBest(versions, { acceptedOnly: true })).toMatchObject({ round: 0 });
  });

  it("finds none when no version is accepted", () => {
    expect(pickBest([{ round: 0, score: 0, accepted: false }], { acceptedOnly: true })).toBeNull();
  });

  it("counts a version without a score as the worst, and does not throw", () => {
    expect(pickBest([{ round: 0, score: 9 }, { round: 1 }])).toMatchObject({ round: 0 });
    expect(pickBest([{ round: 0 }, { round: 1, score: null }])).toMatchObject({ round: 1 });
  });
});

describe("«Конспект»: fallback paths", () => {
  const start = (forced = false) => startFlow(materialDigest, { revisionRounds: 1, forced });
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

  it("reviews the draft with the fewest violations, a tie goes to the later one", () => {
    const written = (about: string, count: number) => [
      { type: "DRAFTED", digest: { ...draft, about } },
      { type: "CHECKED", violations: Array.from({ length: count }, (_, i) => `${about} ${i}`) },
    ];
    const reviewed = (...counts: number[]) =>
      run(
        materialDigest,
        start(),
        counts.flatMap((count, i) => written(`черновик ${i}`, count)),
      ).snapshot.context as MaterialDigestContext;
    expect(reviewed(2, 1, 3)).toMatchObject({
      draft: { about: "черновик 1" },
      violations: ["черновик 1 0"],
    });
    expect(reviewed(1, 1, 2).draft?.about).toBe("черновик 1");
    expect(reviewed(3, 2, 1).draft?.about).toBe("черновик 2");

    // A review starts over: the draft of the round before is not taken back.
    const next = run(materialDigest, start(), [
      drafted,
      { type: "CHECKED", violations: [] },
      { type: "REVIEWED", passed: false, errors: [factError] },
      ...written("вторая", 1),
      ...written("третья", 1),
      ...written("четвёртая", 2),
    ]);
    expect(next.snapshot.value).toBe("reviewing");
    expect((next.snapshot.context as MaterialDigestContext).draft?.about).toBe("третья");
  });

  it("revises once after a Methodologist error, then saves when rounds run out", () => {
    const clean = { type: "CHECKED", violations: [] };
    const wrong = { type: "REVIEWED", passed: false, errors: [factError] };
    const revising = run(materialDigest, start(), [drafted, clean, wrong]);
    expect(revising.snapshot.value).toBe("revising");
    const saving = run(materialDigest, revising, [drafted, clean, wrong]);
    expect(saving.snapshot.value).toBe("saving");
    expect(
      run(materialDigest, saving, [{ type: "SAVED", pickedRound: 1, lastRound: 1 }]).snapshot.value,
    ).toBe("saved");
  });

  describe("picks the version with the lowest score", () => {
    const clean = { type: "CHECKED", violations: [] };
    const review = (score?: number) => ({
      type: "REVIEWED",
      passed: false,
      errors: [factError],
      score,
    });
    const drafted = (about: string) => ({ type: "DRAFTED", digest: { ...draft, about } });
    const best = (step: FlowStep) => (step.snapshot.context as MaterialDigestContext).best;

    it("keeps the first version when the last one is worse", () => {
      const saving = run(materialDigest, start(), [
        drafted("первая"),
        clean,
        review(5),
        drafted("вторая"),
        clean,
        review(10),
      ]);
      expect(saving.snapshot.value).toBe("saving");
      expect(best(saving)).toMatchObject({ round: 0, score: 5, draft: { about: "первая" } });
    });

    it("keeps the later version on a tie, and the better later one", () => {
      const run2 = (second: number) =>
        run(materialDigest, start(), [
          drafted("первая"),
          clean,
          review(5),
          drafted("вторая"),
          clean,
          review(second),
        ]);
      expect(best(run2(5))).toMatchObject({ round: 1, draft: { about: "вторая" } });
      expect(best(run2(2))).toMatchObject({ round: 1, score: 2 });
    });

    it("goes on without an error when a stored review event has no score", () => {
      const saving = run(materialDigest, start(), [
        drafted("первая"),
        clean,
        review(),
        drafted("вторая"),
        clean,
        review(),
      ]);
      expect(saving.snapshot.value).toBe("saving");
      expect(best(saving)).toMatchObject({ round: 1, score: null, draft: { about: "вторая" } });
    });

    it("keeps a version that passed review", () => {
      const saving = run(materialDigest, start(), [
        drafted("первая"),
        clean,
        { type: "REVIEWED", passed: true, errors: [], score: 0 },
      ]);
      expect(best(saving)).toMatchObject({ round: 0, score: 0 });
    });
  });

  describe("the Methodologist finds nothing about the language", () => {
    const clean = { type: "CHECKED", violations: [] };
    const nothing = { type: "REVIEWED", passed: false, errors: [factError], noLanguage: true };

    it("saves no Digest and runs no more correction rounds", () => {
      const step = run(materialDigest, start(), [drafted, clean, nothing]);
      expect(step.snapshot.value).toBe("noLanguage");
      expect(step.actions).toEqual([]);
      expect(isFinal(step.snapshot)).toBe(true);
    });

    it("retells the files after «Всё равно разобрать», and saves with no other review", () => {
      const retelling = run(materialDigest, start(true), [drafted, clean, nothing]);
      expect(retelling.snapshot.value).toBe("retelling");
      expect(retelling.actions.map((a) => a.type)).toEqual(["writeRetelling"]);

      const retold = { ...draft, about: "Пересказ." };
      const saving = run(materialDigest, retelling, [{ type: "DRAFTED", digest: retold }]);
      expect(saving.snapshot.value).toBe("saving");
      expect(saving.snapshot.context).toMatchObject({ retelling: true, best: { draft: retold } });
      const saved = run(materialDigest, saving, [{ type: "SAVED", pickedRound: 0, lastRound: 0 }]);
      expect(saved.snapshot.value).toBe("saved");
    });

    it("fails when the Tutor cannot retell the files", () => {
      const step = run(materialDigest, start(true), [
        drafted,
        clean,
        nothing,
        { type: "MODEL_FAILED" },
      ]);
      expect(step.snapshot.value).toBe("failed");
    });
  });

  it("fails when the model is unavailable", () => {
    expect(run(materialDigest, start(), [{ type: "MODEL_FAILED" }]).snapshot.value).toBe("failed");
  });
});

describe("«Правка Учебника»: fallback paths", () => {
  const start = () => startFlow(textbookEdit, { revisionRounds: 1, trim: true });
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

  it("reviews the edit with the fewest violations, a tie goes to the later one", () => {
    const written = (heading: string, count: number) => [
      { type: "DRAFTED", edit: { ...emptyEdit, upsertAngles: [{ entry: "E1", heading }] } },
      { type: "CHECKED", violations: Array.from({ length: count }, (_, i) => `${heading} ${i}`) },
    ];
    const reviewed = (...counts: number[]) =>
      run(
        textbookEdit,
        start(),
        counts.flatMap((count, i) => written(`правка ${i}`, count)),
      ).snapshot.context as TextbookEditContext;
    expect(reviewed(2, 1, 3)).toMatchObject({
      edit: { upsertAngles: [{ heading: "правка 1" }] },
      violations: ["правка 1 0"],
    });
    expect(reviewed(1, 1, 2).violations).toEqual(["правка 1 0"]);
    expect(reviewed(3, 2, 1).violations).toEqual(["правка 2 0"]);

    // A review starts over: the edit of the round before is not taken back.
    const next = run(textbookEdit, start(), [
      drafted,
      clean,
      notAccepted,
      ...written("вторая", 1),
      ...written("третья", 1),
      ...written("четвёртая", 2),
    ]);
    expect(next.snapshot.value).toBe("reviewing");
    expect((next.snapshot.context as TextbookEditContext).violations).toEqual(["третья 0"]);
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

  const scored = (passed: boolean, score: number) => ({
    type: "REVIEWED",
    passed,
    errors: passed ? [] : [factError],
    score,
  });
  const other = {
    ...emptyEdit,
    upsertAngles: [{ entry: "E1", heading: "Иначе", text: "Иначе." }],
  };
  const twiceNotAccepted = [drafted, clean, notAccepted, drafted, clean, notAccepted];
  const trimmed = { type: "TRIMMED", edit: other, skipped: ["traer"], empty: false };

  it("trims an edit not accepted after the revision round, then applies what is left", () => {
    const trimming = run(textbookEdit, start(), twiceNotAccepted);
    expect(trimming.snapshot.value).toBe("trimming");
    const saving = run(textbookEdit, trimming, [trimmed]);
    expect(saving.snapshot.value).toBe("saving");
    expect(saving.snapshot.context).toMatchObject({
      best: { round: 1, score: null, edit: other },
      skipped: ["traer"],
    });
  });

  it("leaves the Textbook as it was when a trim leaves nothing", () => {
    const step = run(textbookEdit, start(), [
      ...twiceNotAccepted,
      { ...trimmed, edit: emptyEdit, empty: true },
    ]);
    expect(step.snapshot.value).toBe("rejected");
    expect(isFinal(step.snapshot)).toBe(true);
    expect((step.snapshot.context as TextbookEditContext).skipped).toEqual([]);
  });

  it("trims the reviewed edit with the lowest score, a tie goes to the later one", () => {
    const reviewed = (first: number, second: number) =>
      (
        run(textbookEdit, start(), [
          drafted,
          clean,
          scored(false, first),
          { type: "DRAFTED", edit: other },
          clean,
          scored(false, second),
        ]).snapshot.context as TextbookEditContext
      ).reviewed;
    expect(reviewed(1, 5)).toMatchObject({ round: 0, score: 1, edit: emptyEdit });
    expect(reviewed(5, 5)).toMatchObject({ round: 1, score: 5, edit: other, errors: [factError] });
  });

  it("ends an attempt that started before trimming as it did then", () => {
    const old = startFlow(textbookEdit, { revisionRounds: 1, trim: false });
    const step = run(textbookEdit, old, twiceNotAccepted);
    expect(step.snapshot.value).toBe("rejected");
    expect(isFinal(step.snapshot)).toBe(true);
  });

  it("applies the accepted edit when an earlier one with a lower score was not accepted", () => {
    const saving = run(textbookEdit, start(), [
      drafted,
      clean,
      scored(false, 0),
      { type: "DRAFTED", edit: other },
      clean,
      scored(true, 3),
    ]);
    expect(saving.snapshot.value).toBe("saving");
    expect((saving.snapshot.context as TextbookEditContext).best).toEqual({
      round: 1,
      score: 3,
      edit: other,
    });
  });

  it("has no edit to apply before the trim when none is accepted", () => {
    const step = run(textbookEdit, start(), twiceNotAccepted);
    expect((step.snapshot.context as TextbookEditContext).best).toBeNull();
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
