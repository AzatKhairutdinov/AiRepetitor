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

const draft = {
  about: "О прошедшем времени.",
  map: [],
  blocks: [],
  words: [],
  lessonWords: [],
  knownWords: [],
};
const emptyEdit = {
  createTopics: [],
  createEntries: [],
  updateEntries: [],
  upsertAngles: [],
  removeAngles: [],
  links: [],
};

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
      { sourceIds: ["a", "b"] },
      // A lesson of a class, before and after it is given.
      { sourceIds: ["a", "b"], classLesson: "waiting" },
      { sourceIds: ["a", "b"], classLesson: "given" },
      // «Сделать заново»: a redo of a full and of a thin «Конспект».
      ...[true, false].map((fullBefore) => ({
        sourceIds: ["a", "b"],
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
      { type: "LESSON_COPIED" },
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
    inputs: [false, true].flatMap((forced) =>
      [false, true].map((normCheck) => ({ forced, normCheck })),
    ),
    events: [
      { type: "DRAFTED", digest: draft },
      { type: "DRAFTED", digest: draft, noLanguage: true },
      { type: "CHECKED", violations: [] },
      { type: "CHECKED", violations: ["Нет раздела «Примеры»."] },
      { type: "SAVED" },
      { type: "MODEL_FAILED" },
    ] as EventObject[],
  },
  [textbookEdit.id]: {
    inputs: [{ trim: true }],
    events: [
      { type: "DRAFTED", edit: emptyEdit },
      { type: "NEEDS_ENTRIES", edit: emptyEdit, entries: ["E1"] },
      { type: "CHECKED", violations: [] },
      { type: "CHECKED", violations: ["Пункт длиннее 200 слов."] },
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
  const start = () => startFlow(materialProcessing, { sourceIds: ["a", "b"] });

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

    it("go on from the answer of the writer of the Digest to the word step", () => {
      const answered = [{ word: "mesa", translation: "стол" }];
      expect(ctx(digested()).answeredWords).toBeNull();
      const step = run(materialProcessing, start(), [
        ...checked,
        { type: "DIGEST_DONE", words: answered },
      ]);
      expect(step.snapshot.value).toBe("words");
      expect(ctx(step).answeredWords).toEqual(answered);
    });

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

describe("«Обработка материала»: a lesson of a class", () => {
  const read: Ev[] = [
    { type: "SOURCE_DONE", sourceId: "a", ok: true },
    { type: "JUDGED", fit: 1, skippedFiles: [] },
  ];
  const lesson = (classLesson: "waiting" | "given") =>
    startFlow(materialProcessing, { sourceIds: ["a"], classLesson });
  const applied: Ev = { type: "TEXTBOOK_DONE", applied: true };
  const broke: Ev = { type: "PROCESSING_BROKE" };

  it("takes a lesson that is not given to no Textbook and no Dictionary", () => {
    const step = run(materialProcessing, lesson("waiting"), [...read, { type: "DIGEST_DONE" }]);
    expect(step.snapshot.value).toBe("done");
    expect(step.actions).toEqual([]);
  });

  it("copies a given lesson to the learners after the Textbook of the class has it", () => {
    const step = run(materialProcessing, lesson("given"), [
      ...read,
      { type: "DIGEST_DONE" },
      { type: "WORDS_DONE", words: [] },
      applied,
    ]);
    expect(step.snapshot.value).toBe("copying");
    expect(step.actions.map((a) => a.type)).toEqual(["copyToLearners", "remakeHomework"]);
    const done = run(materialProcessing, step, [{ type: "LESSON_COPIED" }]);
    expect(done.snapshot.value).toBe("done");
  });

  it("retries the copies one time, then waits for «Повторить», which copies them again", () => {
    const copying = run(materialProcessing, lesson("given"), [
      ...read,
      { type: "DIGEST_DONE", retelling: true },
    ]);
    expect(copying.snapshot.value).toBe("copying");
    const failed = run(materialProcessing, copying, [broke, { type: "AUTO_RETRY" }, broke]);
    expect(failed.snapshot.value).toBe("copyingFailed");
    expect(stopsHere(materialProcessing, failed.snapshot)).toBe(true);
    const retried = run(materialProcessing, failed, [{ type: "RETRY" }]);
    expect(retried.snapshot.value).toBe("copying");
  });

  it("copies the lesson even when not all of its words were taken", () => {
    const step = run(materialProcessing, lesson("given"), [
      ...read,
      { type: "DIGEST_DONE" },
      { type: "MODEL_FAILED" },
      applied,
      { type: "LESSON_COPIED" },
    ]);
    expect(step.snapshot.value).toBe("wordsFailed");
  });
});

describe("«Обработка материала»: «Сделать заново»", () => {
  const redo = { readBefore: ["a"], fullBefore: true };
  const start = (over: { forced?: boolean; fullBefore?: boolean } = {}) =>
    startFlow(materialProcessing, {
      sourceIds: ["a", "b"],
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
    const facts = { sourceIds: ["a", "b"], forced: false, redo };
    const going = rebuildProcessing({ ...facts, read: ["a"], failed: ["b"], digestShown: false });
    expect(going.value).toBe("relevance");
    expect(going.context).toMatchObject({ redo });
    const lost = rebuildProcessing({ ...facts, read: ["b"], failed: ["a"], digestShown: false });
    expect(lost.value).toBe("failed");
    expect(lost.context).toMatchObject({ failure: "weakerResult" });
  });
});

describe("«Обработка материала»: rebuilt from facts", () => {
  const facts = { sourceIds: ["a", "b", "c"], forced: false };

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
      failure: null,
      failedAt: null,
      textbook: null,
      answeredWords: null,
      namedWords: [],
      words: null,
      wordsFailed: false,
      autoRetries: 0,
      forced: false,
      redo: null,
      classLesson: null,
      retelling: false,
    });
  });

  it("ends a class lesson that is not given with its Digest, and copies a given retelling", () => {
    const shown = { ...facts, read: ["a", "b", "c"], failed: [], digestShown: true };
    expect(rebuildProcessing({ ...shown, classLesson: "waiting" }).value).toBe("done");
    expect(rebuildProcessing({ ...shown, classLesson: "given" }).value).toBe("words");
    const retold = rebuildProcessing({ ...shown, classLesson: "given", retelling: true });
    expect(retold.value).toBe("copying");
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
  const start = (forced = false, normCheck = false) =>
    startFlow(materialDigest, { forced, normCheck });
  const drafted = { type: "DRAFTED", digest: draft };
  const clean = { type: "CHECKED", violations: [] };
  const violated = { type: "CHECKED", violations: ["Нет раздела «Примеры»."] };
  const nothing = { ...drafted, noLanguage: true };
  const context = (step: FlowStep) => step.snapshot.context as MaterialDigestContext;

  it("saves a draft that passes the Code Checks with no other call of a model", () => {
    const saving = run(materialDigest, start(), [drafted, clean]);
    expect(saving.snapshot.value).toBe("saving");
    expect(saving.actions.map((a) => a.type)).toEqual(["saveDigest"]);
    expect(run(materialDigest, saving, [{ type: "SAVED" }]).snapshot.value).toBe("saved");
  });

  it(`saves the draft after ${MAX_CODE_FIXES} fixes by code, with violations left`, () => {
    const fixing = run(materialDigest, start(), [drafted, violated]);
    expect(fixing.actions.map((a) => a.type)).toEqual(["fixByChecks"]);
    const step = run(materialDigest, start(), [
      drafted,
      ...Array.from({ length: MAX_CODE_FIXES }, () => [violated, drafted]).flat(),
      violated,
    ]);
    expect(step.snapshot.value).toBe("saving");
  });

  it("saves the draft with the fewest violations, a tie goes to the later one", () => {
    const written = (about: string, count: number) => [
      { type: "DRAFTED", digest: { ...draft, about } },
      { type: "CHECKED", violations: Array.from({ length: count }, (_, i) => `${about} ${i}`) },
    ];
    const saved = (...counts: number[]) =>
      context(
        run(
          materialDigest,
          start(),
          counts.flatMap((count, i) => written(`черновик ${i}`, count)),
        ),
      );
    expect(saved(2, 1, 3)).toMatchObject({
      draft: { about: "черновик 1" },
      violations: ["черновик 1 0"],
    });
    expect(saved(1, 1, 2).draft?.about).toBe("черновик 1");
    expect(saved(3, 2, 1).draft?.about).toBe("черновик 2");
  });

  describe("the writer finds nothing about the language", () => {
    it("saves no Digest and checks nothing", () => {
      const step = run(materialDigest, start(), [nothing]);
      expect(step.snapshot.value).toBe("noLanguage");
      expect(step.actions).toEqual([]);
      expect(isFinal(step.snapshot)).toBe(true);
    });

    it("retells the files after «Всё равно разобрать», and saves the retelling unchecked", () => {
      const retelling = run(materialDigest, start(true), [nothing]);
      expect(retelling.snapshot.value).toBe("retelling");
      expect(retelling.actions.map((a) => a.type)).toEqual(["writeRetelling"]);

      const retold = { ...draft, about: "Пересказ." };
      const saving = run(materialDigest, retelling, [{ type: "DRAFTED", digest: retold }]);
      expect(saving.snapshot.value).toBe("saving");
      expect(saving.snapshot.context).toMatchObject({ retelling: true, draft: retold });
      expect(run(materialDigest, saving, [{ type: "SAVED" }]).snapshot.value).toBe("saved");
    });

    it("fails when the model cannot retell the files", () => {
      const step = run(materialDigest, start(true), [nothing, { type: "MODEL_FAILED" }]);
      expect(step.snapshot.value).toBe("failed");
    });
  });

  it.each([
    ["writing", [] as Ev[]],
    ["a fix", [drafted, violated] as Ev[]],
  ])("fails when the model gives no answer for %s", (_, path) => {
    const step = run(materialDigest, start(), [...path, { type: "MODEL_FAILED" }]);
    expect(step.snapshot.value).toBe("failed");
  });

  describe("with the check against the language norm on", () => {
    const checked = () => run(materialDigest, start(false, true), [drafted, clean]);

    it("checks a draft that passes the Code Checks, and saves what the check gives", () => {
      const checking = checked();
      expect(checking.snapshot.value).toBe("normCheck");
      expect(checking.actions.map((a) => a.type)).toEqual(["checkNorm"]);

      const fixed = { ...draft, about: "Проверенный." };
      const saving = run(materialDigest, checking, [{ type: "DRAFTED", digest: fixed }]);
      expect(saving.snapshot.value).toBe("saving");
      expect(saving.actions.map((a) => a.type)).toEqual(["saveDigest"]);
      expect(context(saving).draft).toEqual(fixed);
    });

    it("checks the draft that is left after the last fix by code", () => {
      const step = run(materialDigest, start(false, true), [
        drafted,
        ...Array.from({ length: MAX_CODE_FIXES }, () => [violated, drafted]).flat(),
        violated,
      ]);
      expect(step.snapshot.value).toBe("normCheck");
    });

    it("saves the draft as written when the check fails", () => {
      const saving = run(materialDigest, checked(), [{ type: "MODEL_FAILED" }]);
      expect(saving.snapshot.value).toBe("saving");
      expect(context(saving).draft).toEqual(draft);
    });

    it("does not check a retelling", () => {
      const saving = run(materialDigest, start(true, true), [nothing, drafted]);
      expect(saving.snapshot.value).toBe("saving");
    });
  });
});

describe("«Правка Учебника»: fallback paths", () => {
  const start = (trim = true) => startFlow(textbookEdit, { trim });
  const drafted = { type: "DRAFTED", edit: emptyEdit };
  const clean = { type: "CHECKED", violations: [] };
  const violated = { type: "CHECKED", violations: ["Пункт длиннее 200 слов."] };
  /** The first answer and every fix of it keep a violation. */
  const stillWrong = [
    drafted,
    ...Array.from({ length: MAX_CODE_FIXES }, () => [violated, drafted]).flat(),
    violated,
  ];
  const context = (step: FlowStep) => step.snapshot.context as TextbookEditContext;

  it("applies an edit that passes the Code Checks, with no other model step", () => {
    const saving = run(textbookEdit, start(), [drafted, clean]);
    expect(saving.snapshot.value).toBe("saving");
    expect(saving.actions.map((a) => a.type)).toEqual(["applyEdit"]);
    expect(run(textbookEdit, saving, [{ type: "SAVED", touched: [] }]).snapshot.value).toBe(
      "saved",
    );
  });

  it("asks once more with the Entries it changed unseen, then goes on", () => {
    const needs = { type: "NEEDS_ENTRIES", edit: emptyEdit, entries: ["id-1"] };
    const widened = run(textbookEdit, start(), [needs]);
    expect(widened.snapshot.value).toBe("drafting");
    expect(widened.actions.map((a) => a.type)).toEqual(["writeEdit"]);
    expect(context(widened)).toMatchObject({ extraEntries: ["id-1"], widened: true });
    expect(run(textbookEdit, widened, [needs]).snapshot.value).toBe("codeChecks");
  });

  it(`trims the edit with violations left after ${MAX_CODE_FIXES} fixes by code`, () => {
    expect(run(textbookEdit, start(), stillWrong).snapshot.value).toBe("trimming");
  });

  it("trims the edit with the fewest violations, a tie goes to the later one", () => {
    const written = (heading: string, count: number) => [
      { type: "DRAFTED", edit: { ...emptyEdit, upsertAngles: [{ entry: "E1", heading }] } },
      { type: "CHECKED", violations: Array.from({ length: count }, (_, i) => `${heading} ${i}`) },
    ];
    const trimmed = (...counts: number[]) =>
      context(
        run(
          textbookEdit,
          start(),
          counts.flatMap((count, i) => written(`правка ${i}`, count)),
        ),
      );
    expect(trimmed(2, 1, 3)).toMatchObject({
      edit: { upsertAngles: [{ heading: "правка 1" }] },
      violations: ["правка 1 0"],
    });
    expect(trimmed(1, 1, 2).violations).toEqual(["правка 1 0"]);
    expect(trimmed(3, 2, 1).violations).toEqual(["правка 2 0"]);
  });

  const other = {
    ...emptyEdit,
    upsertAngles: [{ entry: "E1", heading: "Иначе", text: "Иначе." }],
  };
  const trimmed = { type: "TRIMMED", edit: other, skipped: ["traer"], empty: false };

  it("applies what a trim left", () => {
    const saving = run(textbookEdit, start(), [...stillWrong, trimmed]);
    expect(saving.snapshot.value).toBe("saving");
    expect(context(saving)).toMatchObject({ edit: other, skipped: ["traer"] });
  });

  it("leaves the Textbook as it was when a trim leaves nothing", () => {
    const step = run(textbookEdit, start(), [
      ...stillWrong,
      { ...trimmed, edit: emptyEdit, empty: true },
    ]);
    expect(step.snapshot.value).toBe("rejected");
    expect(isFinal(step.snapshot)).toBe(true);
    expect(context(step).skipped).toEqual([]);
  });

  it("ends an attempt that started before trimming as it did then", () => {
    const step = run(textbookEdit, start(false), stillWrong);
    expect(step.snapshot.value).toBe("rejected");
    expect(isFinal(step.snapshot)).toBe(true);
  });

  it.each([
    ["writing", [] as Ev[]],
    ["a fix", [drafted, violated] as Ev[]],
  ])("fails when the model gives no answer for %s", (_, path) => {
    const step = run(textbookEdit, start(), [...path, { type: "MODEL_FAILED" }]);
    expect(step.snapshot.value).toBe("failed");
  });
});
