// Offline check of the metrics: recorded answers of a baseline and five variants, no model, no key.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadCases } from "./case.ts";
import {
  type CaseResult,
  KEEP_TODAYS,
  PRICE_UNKNOWN,
  type VariantMetrics,
  type VariantRun,
  analyze,
  computeMetrics,
  formatPrice,
  isMatch,
  paretoFrontier,
  quotesOverlap,
} from "./metrics.ts";

const recorded = (name: string) =>
  JSON.parse(
    readFileSync(path.join(import.meta.dirname, "recorded", `${name}.json`), "utf8"),
  ) as VariantRun;

// today: the current Methodologist. tuned: as dear as today, finds more, no false alarm.
// double: two calls, finds more again. cheap: a cheap model that misses the added claims.
// unpriced: finds all, the model has no price. big: finds all, four times today's price.
const today = recorded("today");
// The recorded answers are a snapshot of the reference set when they were made; a case added later
// has no recorded answer, so the offline checks use the cases of the snapshot.
const cases = loadCases().filter((c) => today.results.some((r) => r.caseId === c.id));
const [tuned, double, cheap, unpriced, big] = ["tuned", "double", "cheap", "unpriced", "big"].map(
  recorded,
) as [VariantRun, VariantRun, VariantRun, VariantRun, VariantRun];

const kind = (m: VariantMetrics, name: string) => m.perKind.find((k) => k.kind === name)!;

describe("matching", () => {
  const expected = { kind: "факт", quote: "El año pasado viajamos a Perú." };

  it("counts a finding with the same kind and the same quote", () => {
    expect(isMatch(expected, expected)).toBe(true);
  });

  it("counts a quote that is cut short, or has more around it, or differs in case and punctuation", () => {
    expect(quotesOverlap("viajamos a Perú", expected.quote)).toBe(true);
    expect(quotesOverlap("Dijo: «El año pasado viajamos a Perú», y rió.", expected.quote)).toBe(
      true,
    );
    expect(quotesOverlap("el año pasado viajamos a perú", expected.quote)).toBe(true);
  });

  it("does not count a different kind", () => {
    expect(isMatch({ kind: "пропуск", quote: expected.quote }, expected)).toBe(false);
  });

  it("does not count a quote that does not overlap", () => {
    expect(isMatch({ kind: "факт", quote: "Anoche cenamos pizza." }, expected)).toBe(false);
    expect(isMatch({ kind: "факт", quote: "" }, expected)).toBe(false);
  });

  it("does not count a quote that shares less than half of the shorter one", () => {
    expect(quotesOverlap("El año que viene será mejor", expected.quote)).toBe(false);
  });
});

describe("metrics of the baseline", () => {
  const m = computeMetrics(cases, today);

  it("gives recall and precision for each error kind", () => {
    expect(m.perKind.map((k) => k.kind)).toEqual([
      "добавлено",
      "дубль",
      "простой русский",
      "слиты ракурсы",
      "факт",
    ]);
    // It says «простой русский» where «факт» is expected. With one false alarm in a clean case,
    // that puts «простой русский» down to 1 right of 3, and it misses one of its two errors.
    expect(kind(m, "простой русский")).toMatchObject({ recall: 1 / 2, precision: 1 / 3 });
    expect(kind(m, "факт")).toMatchObject({ recall: 0, precision: null });
    expect(kind(m, "добавлено")).toMatchObject({ recall: 1, precision: 1 });
    expect(kind(m, "слиты ракурсы")).toMatchObject({ recall: 1, precision: 1 });
    expect(kind(m, "дубль")).toMatchObject({ recall: 1, precision: 1 });
    expect(m.recall).toBe(6 / 8);
    expect(m.precision).toBe(6 / 8);
  });

  it("counts a quote cut short as a match", () => {
    const addedOfEdit04 = today.results.find((r) => r.caseId === "edit-04-invented-example");
    expect(addedOfEdit04?.findings[0]?.quote).toBe("cenamos pizza");
    expect(kind(m, "добавлено").expectedFound).toBe(2);
  });

  it("gives the false alarm rate as the share of clean cases with a finding", () => {
    expect(cases.filter((c) => c.clean)).toHaveLength(4);
    expect(m.falseAlarmRate).toBe(1 / 4);
    expect(computeMetrics(cases, tuned).falseAlarmRate).toBe(0);
  });

  it("gives one quality value, the mean F1 of the kinds", () => {
    expect(m.quality).toBeCloseTo((1 + 1 + 2 / 5 + 1 + 0) / 5, 10);
  });

  it("gives price, time and tokens for each Material", () => {
    expect(m.priceMicroUsdPerMaterial).toBe(3000);
    expect(m.msPerMaterial).toBe(2000);
    expect(m.tokensPerMaterial).toBe(5500);
  });
});

describe("metrics over the covered kinds", () => {
  const covers = ["факт", "добавлено"];
  const m = computeMetrics(cases, today, covers);

  it("counts only the errors and the findings of those kinds", () => {
    expect(m.perKind.map((k) => k.kind)).toEqual(["добавлено", "факт"]);
    expect(kind(m, "добавлено")).toMatchObject({
      expected: 2,
      expectedFound: 2,
      found: 2,
      foundRight: 2,
    });
    expect(kind(m, "факт")).toMatchObject({ expected: 1, expectedFound: 0, found: 0 });
    expect(m.recall).toBe(2 / 3);
    expect(m.precision).toBe(1);
  });

  it("leaves a finding of another kind out of the false alarms", () => {
    // Today's one false alarm is a «простой русский» in a clean case: it is no false alarm over
    // these kinds.
    expect(computeMetrics(cases, today).falseAlarmRate).toBe(1 / 4);
    expect(m.falseAlarmRate).toBe(0);
  });

  it("counts a Material as clean when it has no expected error of those kinds", () => {
    const run = {
      ...today,
      results: today.results.map((r) => ({
        ...r,
        findings: [...r.findings, { kind: "факт", quote: "nada de nada" }],
      })),
    };
    const withCovered = cases.filter((c) => c.expected.some((e) => covers.includes(e.kind)));
    const cleanOverKinds = cases.length - withCovered.length;
    expect(computeMetrics(cases, run, covers).falseAlarmRate).toBe(1);
    expect(cleanOverKinds).toBeGreaterThan(cases.filter((c) => c.clean).length);
  });

  it("shows a covered kind that has no error and no finding, with no rate", () => {
    const empty = computeMetrics(cases, today, ["нет такого"]);
    expect(empty.perKind).toEqual([
      expect.objectContaining({ kind: "нет такого", expected: 0, found: 0, recall: null }),
    ]);
  });

  it("counts every call for price and time, whatever the kinds", () => {
    const all = computeMetrics(cases, double);
    const covered = computeMetrics(cases, double, covers);
    expect(covered.priceMicroUsdPerMaterial).toBe(all.priceMicroUsdPerMaterial);
    expect(covered.msPerMaterial).toBe(all.msPerMaterial);
  });
});

describe("a run of a decision model", () => {
  const noCall = (grounding: CaseResult["grounding"]): VariantRun => ({
    ...today,
    results: today.results.map((r, i) =>
      i === 0 ? { ...r, calls: [], findings: [], ...(grounding ? { grounding } : {}) } : r,
    ),
  });

  it("may hold no call for a work with no claim: nothing was asked, nothing was paid", () => {
    const m = computeMetrics(cases, noCall([]));
    expect(m.priceMicroUsdPerMaterial).toBe((3000 * (cases.length - 1)) / cases.length);
  });

  it("still fails for a result with no call and no stored claims", () => {
    expect(() => computeMetrics(cases, noCall(undefined))).toThrow(/has no call/);
  });
});

describe("metrics of the variants", () => {
  it("counts all calls of a variant", () => {
    const m = computeMetrics(cases, double);
    expect(m.priceMicroUsdPerMaterial).toBe(5000);
    expect(m.msPerMaterial).toBe(4000);
    expect(m.tokensPerMaterial).toBe(11000);
  });

  it("gives a kind nobody found no precision, and a quality of 0 for the kind", () => {
    const m = computeMetrics(cases, cheap);
    expect(kind(m, "добавлено")).toMatchObject({ recall: 0, precision: null });
    expect(m.falseAlarmRate).toBe(1 / 4);
    expect(m.quality).toBeCloseTo((0 + 2 / 3 + 1 / 2 + 0 + 0) / 5, 10);
  });

  it("shows an unknown price as «price unknown», never as 0", () => {
    const m = computeMetrics(cases, unpriced);
    expect(m.priceMicroUsdPerMaterial).toBeNull();
    expect(formatPrice(m.priceMicroUsdPerMaterial)).toBe(PRICE_UNKNOWN);
    expect(formatPrice(3000)).toBe("$0.0030");
    expect(formatPrice(0)).toBe("$0.0000");
  });

  it("makes the price unknown when one call of one case has no price", () => {
    const one = (r: CaseResult, i: number): CaseResult =>
      i === 0 ? { ...r, calls: [...r.calls, { ...r.calls[0]!, costMicroUsd: null }] } : r;
    const run = { ...today, results: today.results.map(one) };
    expect(computeMetrics(cases, run).priceMicroUsdPerMaterial).toBeNull();
  });

  it("refuses answers that do not cover the set exactly", () => {
    const [first, ...rest] = today.results;
    expect(() => computeMetrics(cases, { ...today, results: rest })).toThrow(/no result for/);
    expect(() => computeMetrics(cases, { ...today, results: [first!, ...today.results] })).toThrow(
      /two results/,
    );
    expect(() =>
      computeMetrics(cases, { ...today, results: [...today.results, { ...first!, caseId: "x" }] }),
    ).toThrow(/unknown case/);
    expect(() =>
      computeMetrics(cases, { ...today, results: [{ ...first!, calls: [] }, ...rest] }),
    ).toThrow(/no call/);
  });
});

describe("the Pareto frontier", () => {
  const all = [today, tuned, double, cheap, unpriced, big].map((run) => computeMetrics(cases, run));

  it("keeps the variants that no other beats on both quality and price, cheapest first", () => {
    expect(paretoFrontier(all).map((m) => m.name)).toEqual(["cheap", "tuned", "double", "big"]);
  });

  it("drops the baseline that «tuned» beats at the same price, and the variant with no price", () => {
    const names = paretoFrontier(all).map((m) => m.name);
    expect(names).not.toContain("today");
    expect(names).not.toContain("unpriced");
  });
});

describe("the recommendations", () => {
  const answers = (variants: VariantRun[], baseline: VariantRun = today) =>
    analyze(cases, baseline, variants).recommendations.map((r) => [r.limit, r.answer]);

  it("picks the best variant inside limit A (1.0 times) and limit B (2.0 times)", () => {
    const analysis = analyze(cases, today, [tuned, double, cheap, unpriced, big]);
    expect(analysis.frontier).toEqual(["cheap", "tuned", "double", "big"]);
    // «double» costs 1.67 times the price, so only «tuned» fits A. «big» costs 4 times, «unpriced» has no price.
    expect(analysis.recommendations).toEqual([
      { limit: "A", times: 1, answer: "tuned" },
      { limit: "B", times: 2, answer: "double" },
    ]);
  });

  it("lets a variant at exactly the limit in", () => {
    // «double» takes 2.0 times the time of «today»: it fits B and no more.
    expect(answers([double])).toEqual([
      ["A", KEEP_TODAYS],
      ["B", "double"],
    ]);
  });

  it("keeps a variant out that is over the limit in time alone", () => {
    const slow = {
      ...tuned,
      name: "slow",
      results: tuned.results.map((r) => ({ ...r, calls: [{ ...r.calls[0]!, ms: 2001 }] })),
    };
    expect(answers([slow])).toEqual([
      ["A", KEEP_TODAYS],
      ["B", "slow"],
    ]);
  });

  it("answers «keep today's Methodologist» when no variant beats the baseline inside a limit", () => {
    // «cheap» fits both limits and finds less. «big» finds more and costs too much.
    expect(answers([cheap, big])).toEqual([
      ["A", KEEP_TODAYS],
      ["B", KEEP_TODAYS],
    ]);
    expect(answers([])).toEqual([
      ["A", KEEP_TODAYS],
      ["B", KEEP_TODAYS],
    ]);
  });

  it("does not recommend a variant that only ties the baseline", () => {
    expect(answers([{ ...today, name: "same" }])).toEqual([
      ["A", KEEP_TODAYS],
      ["B", KEEP_TODAYS],
    ]);
  });

  it("refuses to set a limit when the baseline price is unknown", () => {
    expect(() => analyze(cases, unpriced, [tuned])).toThrow(/baseline price is unknown/);
  });

  it("refuses two runs with one name", () => {
    expect(() => analyze(cases, today, [{ ...tuned, name: "today" }])).toThrow(/share a name/);
  });
});
