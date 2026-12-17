// Offline check of the threshold tuning and of the findings at any threshold, on stored probabilities.
import { describe, expect, it } from "vitest";
import { type MethodologistCase, loadCases } from "./case.ts";
import { extractClaims } from "./claims.ts";
import type { CheckedClaim, VariantRun } from "./metrics.ts";
import {
  DECISION_KINDS,
  DEFAULT_THRESHOLD,
  type GroundedCase,
  THRESHOLD_GRID,
  decisionResult,
  findingKind,
  findingsAtThreshold,
  tuneThreshold,
} from "./threshold.ts";

const cases = loadCases();
const named = (id: string) => cases.find((c) => c.id === id)!;

/** The claims of a case with a probability each: `probability` gets the text of the claim. */
function grounded(c: MethodologistCase, probability: (text: string) => number): GroundedCase {
  const grounding = extractClaims(c).map((claim): CheckedClaim => ({
    id: claim.id,
    kind: claim.kind,
    group: claim.group,
    quote: claim.quote,
    text: claim.text,
    probability: probability(claim.text),
  }));
  return { case: c, grounding };
}

const WRONG_DIGEST = "У глаголов на -er и -ir окончания разные.";
const WRONG_EDIT = "Неправильные глаголы tener и poder меняют основу: tuve, pude.";
const digest = named("digest-10-contradiction");
const edit = named("edit-05-invented-rule");

describe("the grid", () => {
  it("runs from 0.05 to 0.95 in steps of 0.05", () => {
    expect(THRESHOLD_GRID).toHaveLength(19);
    expect(THRESHOLD_GRID[0]).toBe(0.05);
    expect(THRESHOLD_GRID.at(-1)).toBe(0.95);
    expect(THRESHOLD_GRID.map((t) => Math.round(t * 100) % 5)).toEqual(Array(19).fill(0));
  });
});

describe("tuneThreshold", () => {
  it("takes the lowest threshold of those with the best accuracy", () => {
    // The wrong claims have 0.1 and 0.2; every other claim has 0.9. Thresholds 0.25 to 0.9 are all right.
    const p = (text: string) => (text === WRONG_DIGEST ? 0.1 : text === WRONG_EDIT ? 0.2 : 0.9);
    const tuning = tuneThreshold([grounded(digest, p), grounded(edit, p)]);
    expect(tuning.best).toEqual({ threshold: 0.25, accuracy: 1 });
    expect(tuning.grid).toHaveLength(19);
    expect(tuning.grid.find((s) => s.threshold === 0.15)!.accuracy).toBeLessThan(1);
  });

  it("counts the accuracy over the claims of the main group", () => {
    const p = (text: string) => (text === WRONG_DIGEST ? 0.7 : 0.9);
    const tuning = tuneThreshold([grounded(digest, p)]);
    const main = extractClaims(digest).filter((c) => c.group === "main").length;
    expect(tuning.claims).toBe(main);
    // The wrong claim sits at 0.7: the best threshold is 0.75, and every claim is judged right.
    expect(tuning.best).toEqual({ threshold: 0.75, accuracy: 1 });
    expect(tuning.grid.find((s) => s.threshold === 0.05)!.accuracy).toBe((main - 1) / main);
  });

  it("leaves the claims of the example group out", () => {
    const c = named("edit-04-invented-example");
    const quote = "Anoche cenamos pizza.";
    const p = (text: string) => (text.includes(quote) ? 0.01 : 0.9);
    const tuning = tuneThreshold([grounded(c, p)]);
    const all = extractClaims(c);
    expect(all.some((claim) => claim.group === "example")).toBe(true);
    expect(tuning.claims).toBe(all.filter((claim) => claim.group === "main").length);
    // An example at 0.01 would make a threshold of 0.05 a better one if it counted as wrong.
    expect(tuning.best.accuracy).toBe(1);
  });

  it("does not count an expected error of a kind the variant does not cover", () => {
    // A Digest variant finds «факт»; an expected «пропуск» with the same quote is not its claim.
    const other: MethodologistCase = {
      ...digest,
      expected: digest.expected.map((e) => ({ ...e, kind: "пропуск" })),
    };
    const p = (text: string) => (text === WRONG_DIGEST ? 0.1 : 0.9);
    const tuning = tuneThreshold([grounded(other, p)]);
    // Every claim is right, so the claim at 0.1 is judged wrong only by a threshold above it.
    expect(tuning.best.threshold).toBe(0.05);
    expect(tuning.best.accuracy).toBe(1);
  });

  it("fails when there is no claim of the main group", () => {
    expect(() => tuneThreshold([])).toThrow(/nothing to tune/);
    expect(() =>
      tuneThreshold([grounded(named("edit-03-clean-material-processed-again"), () => 0.9)]),
    ).toThrow(/nothing to tune/);
  });
});

describe("findingsAtThreshold", () => {
  const p = (text: string) => (text === WRONG_EDIT ? 0.3 : text.includes("Anoche") ? 0.1 : 0.9);
  const { case: c, grounding } = grounded(edit, p);
  const example = grounding.find((g) => g.group === "example")!;

  it("lists the main group at any threshold", () => {
    expect(findingsAtThreshold(c, grounding, 0.25)).toEqual([]);
    expect(findingsAtThreshold(c, grounding, 0.35)).toEqual([
      { kind: "добавлено", quote: WRONG_EDIT },
    ]);
    // A claim at the threshold is no finding.
    expect(findingsAtThreshold(c, grounding, 0.3)).toEqual([]);
  });

  it("lists the claims of both groups when asked", () => {
    const low = grounding.map((g) => ({ ...g, probability: g.group === "example" ? 0.1 : 0.9 }));
    expect(findingsAtThreshold(c, low, 0.5)).toEqual([]);
    expect(findingsAtThreshold(c, low, 0.5, "all")).toContainEqual({
      kind: "добавлено",
      quote: example.quote,
    });
    expect(findingsAtThreshold(c, low, 0.5, "all")).toHaveLength(
      low.filter((g) => g.group === "example").length,
    );
  });

  it("uses «факт» for a Digest", () => {
    const g = grounded(digest, (text) => (text === WRONG_DIGEST ? 0.1 : 0.9));
    expect(findingsAtThreshold(g.case, g.grounding, 0.5)).toEqual([
      { kind: "факт", quote: WRONG_DIGEST },
    ]);
  });
});

describe("the kinds of a decision model", () => {
  it("are the kinds of the findings of both case types", () => {
    for (const c of cases) expect(DECISION_KINDS).toContain(findingKind(c));
  });
});

describe("the result of a decision model", () => {
  // Every case: today's run with no finding, and a run of the model with the stored claims.
  const today: VariantRun = {
    name: "today",
    results: cases.map((c) => ({
      caseId: c.id,
      findings: [],
      calls: [{ inputTokens: 1000, outputTokens: 0, ms: 1000, costMicroUsd: 1000 }],
    })),
  };
  const model = (probability: (text: string) => number): VariantRun => ({
    name: "model",
    results: cases.map((c) => {
      const grounding = grounded(c, probability).grounding;
      return {
        caseId: c.id,
        findings: findingsAtThreshold(c, grounding, DEFAULT_THRESHOLD),
        calls:
          grounding.length === 0
            ? []
            : [{ inputTokens: 500, outputTokens: 0, ms: 250, costMicroUsd: 100 }],
        grounding,
      };
    }),
  });
  const wrong = (text: string) => text === WRONG_DIGEST || text === WRONG_EDIT;
  const result = (run: VariantRun) => decisionResult(cases, today, run, DECISION_KINDS);

  it("counts the claims at 0.5 and at the tuned threshold, over the covered kinds", () => {
    // The wrong claims get 0.4: found at 0.5, and the tuned threshold is the lowest that finds them.
    const r = result(model((text) => (wrong(text) ? 0.4 : 0.95)));
    expect(r.tuning.best.threshold).toBe(0.45);
    expect(r.atDefault.perKind.map((k) => k.kind)).toEqual(["добавлено", "факт"]);
    expect(r.atDefault.precision).toBe(1);
    expect(r.tuned).toEqual(r.atDefault);
    expect(r.today.recall).toBe(0);
    expect(r.todayAll.perKind.length).toBeGreaterThan(2);
  });

  it("moves the threshold with no second call: the same calls give the metrics of both", () => {
    // A wrong claim at 0.7 is missed at 0.5; the tuning finds it at 0.75.
    const r = result(model((text) => (wrong(text) ? 0.7 : 0.95)));
    expect(r.atDefault.recall).toBe(0);
    expect(r.tuning.best.threshold).toBe(0.75);
    expect(r.tuned.recall).toBeGreaterThan(0);
    expect(r.tuned.priceMicroUsdPerMaterial).toBe(r.atDefault.priceMicroUsdPerMaterial);
    expect(r.tuned.msPerMaterial).toBe(r.atDefault.msPerMaterial);
  });

  it("counts a claim of the group «example» in no number", () => {
    const exampleText = extractClaims(digest).find((claim) => claim.group === "example")!.text;
    const low = result(model((text) => (text === exampleText ? 0.01 : 0.95)));
    expect(low.atDefault.falseAlarmRate).toBe(0);
    expect(low.atDefault.perKind.every((k) => k.found === 0)).toBe(true);
    expect(low.tuning.claims).toBe(
      cases.flatMap((c) => extractClaims(c)).filter((claim) => claim.group === "main").length,
    );
  });

  it("fails and names the case when a run has no stored claims", () => {
    const run = model(() => 0.9);
    const bare = {
      ...run,
      results: run.results.map((r) => ({ caseId: r.caseId, findings: r.findings, calls: r.calls })),
    };
    expect(() => result(bare)).toThrow(/model: no stored claims for digest-/);
  });
});

describe("the check of the made-up examples and what stays with the Methodologist", () => {
  const planted = named("digest-02-invented-example");
  const clean = named("digest-01-clean-indefinido");
  const PLANTED_QUOTE = "El año pasado viajamos a Perú.";
  const run = (probability: (text: string) => number, set: MethodologistCase[]): VariantRun => ({
    name: "model",
    results: set.map((c) => {
      const grounding = grounded(c, probability).grounding;
      return {
        caseId: c.id,
        findings: findingsAtThreshold(c, grounding, DEFAULT_THRESHOLD),
        calls: [{ inputTokens: 500, outputTokens: 0, ms: 250, costMicroUsd: 100 }],
        grounding,
      };
    }),
  });
  const result = (probability: (text: string) => number, set: MethodologistCase[]) =>
    decisionResult(
      set,
      run(() => 0.9, set),
      run(probability, set),
      DECISION_KINDS,
    );
  /** One wrong claim of the main group, so that the tuning has something to find. */
  const wrongMain = (text: string) => text === WRONG_DIGEST;
  const set = [digest, planted, clean];

  it("counts a planted example that is below the tuned threshold as found", () => {
    const r = result((t) => (wrongMain(t) ? 0.1 : t.includes(PLANTED_QUOTE) ? 0.05 : 0.9), set);
    expect(r.tuning.best.threshold).toBe(0.15);
    expect(r.examples.planted).toEqual([{ caseId: planted.id, quote: PLANTED_QUOTE, found: true }]);
    // The planted example is a finding of the second line only.
    expect(r.tuned.recall).toBe(0.5);
    expect(r.withExamples.recall).toBe(1);
    expect(r.withExamples.perKind.find((k) => k.kind === "факт")!.found).toBe(
      r.tuned.perKind.find((k) => k.kind === "факт")!.found + 1,
    );
    expect(r.examples.falseClaims).toBe(0);
  });

  it("counts a planted example that is above the threshold as missed", () => {
    const r = result((t) => (wrongMain(t) ? 0.1 : 0.9), set);
    expect(r.examples.planted.map((p) => p.found)).toEqual([false]);
    expect(r.examples.below).toBe(0);
  });

  it("counts a made-up example below the threshold in a clean Material as a false alarm", () => {
    // The made-up examples of the clean Material also stand in other Materials of the set, so every
    // claim with the same text is below the threshold and counts as a false claim.
    const example = extractClaims(clean).find((claim) => claim.group === "example")!;
    const same = set.flatMap((c) => extractClaims(c)).filter((c) => c.text === example.text).length;
    const r = result((t) => (wrongMain(t) ? 0.1 : t === example.text ? 0.05 : 0.9), set);
    expect(r.examples.falseClaims).toBe(same);
    expect(r.examples.cleanMaterials).toBe(1);
    expect(r.examples.flaggedMain).toBe(0);
    expect(r.examples.flaggedWithExamples).toBe(1);
    expect(r.tuned.falseAlarmRate).toBe(0);
    expect(r.withExamples.falseAlarmRate).toBe(1);
  });

  it("leaves the numbers of the main group as they are when the examples are checked", () => {
    const p = (t: string) => (wrongMain(t) ? 0.1 : t.includes(PLANTED_QUOTE) ? 0.05 : 0.9);
    const r = result(p, set);
    const main = decisionResult(
      set,
      run(() => 0.9, set),
      run((t) => (t.includes(PLANTED_QUOTE) ? 0.9 : p(t)), set),
      DECISION_KINDS,
    );
    expect(r.tuned).toEqual(main.tuned);
    expect(r.atDefault).toEqual(main.atDefault);
    expect(r.tuning).toEqual(main.tuning);
  });

  it("lists the kinds that the variant does not cover, in the order of the set", () => {
    const { remaining } = result(() => 0.9, cases);
    expect(remaining.uncovered.map((u) => u.kind)).toEqual([
      "пропуск",
      "шаблон",
      "простой русский",
      "слиты ракурсы",
      "дубль",
    ]);
    expect(remaining.uncovered.map((u) => u.errors.length)).toEqual([3, 2, 4, 1, 2]);
    expect(remaining.uncovered[0]!.errors[0]).toMatchObject({ caseId: "digest-04-missed-rule" });
    expect(remaining.expected).toBe(cases.flatMap((c) => c.expected).length);
  });

  it("lists an expected error of a covered kind that no checked claim overlaps", () => {
    // The run has no claim at all for the Digest with the contradiction: nothing overlaps its error.
    const full = run(() => 0.9, cases);
    const bare = {
      ...full,
      results: full.results.map((r) => (r.caseId === digest.id ? { ...r, grounding: [] } : r)),
    };
    const { remaining } = decisionResult(cases, full, bare, DECISION_KINDS);
    expect(remaining.unreached.map((e) => e.caseId)).toContain(digest.id);
    expect(
      decisionResult(cases, full, full, DECISION_KINDS).remaining.unreached.map((e) => e.caseId),
    ).not.toContain(digest.id);
  });

  it("leaves an expected «факт» of an edit to the Methodologist: the findings of an edit are «добавлено»", () => {
    const { remaining } = result(() => 0.9, cases);
    expect(remaining.unreached).toContainEqual(
      expect.objectContaining({ caseId: "edit-09-wrong-example", kind: "факт" }),
    );
  });
});
