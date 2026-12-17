// Offline check of the scoring rules over stored reports: weights, the importance threshold, the stop
// rules and the pairwise comparison. Recorded answers, no model, no key.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadCases, loadChains } from "./case.ts";
import { type VariantRun, computeMetrics } from "./metrics.ts";
import {
  ERROR_WEIGHTS,
  IMPORTANCE_THRESHOLD,
  type PairwiseResult,
  STOP_RULES,
  type StoredChains,
  applyStopRule,
  important,
  metricsAtThreshold,
  pairwiseMetrics,
  stopRound,
  truthOfPair,
  weightedRates,
} from "./scoring.ts";

const recorded = <T>(name: string) =>
  JSON.parse(readFileSync(path.join(import.meta.dirname, "recorded", `${name}.json`), "utf8")) as T;

const chains = loadChains();
const today = recorded<VariantRun>("today");
// The recorded answers are a snapshot of the reference set when they were made; a case added later
// has no recorded answer, so the offline checks use the cases of the snapshot.
const cases = loadCases().filter((c) => today.results.some((r) => r.caseId === c.id));
const stored = recorded<StoredChains>("chains");
const pairwise = recorded<{ results: PairwiseResult[] }>("pairwise").results;
const rule = (name: string) => STOP_RULES.find((r) => r.name === name)!;
const f = (kind: string) => ({ kind, quote: "q" });

describe("weights and the importance threshold", () => {
  it("weighs a wrong fact most, and a break of form least", () => {
    expect(ERROR_WEIGHTS["факт"]).toBeGreaterThan(ERROR_WEIGHTS["пропуск"]!);
    expect(ERROR_WEIGHTS["пропуск"]).toBeGreaterThan(ERROR_WEIGHTS["шаблон"]!);
    expect(IMPORTANCE_THRESHOLD).toBe(2);
  });

  it("ignores the errors below the threshold", () => {
    const errors = [f("факт"), f("шаблон"), f("дубль"), f("простой русский")];
    expect(important(errors).map((e) => e.kind)).toEqual(["факт", "дубль"]);
    expect(important(errors, 1)).toHaveLength(4);
    expect(important(errors, 3).map((e) => e.kind)).toEqual(["факт"]);
  });

  it("refuses an error kind that has no weight", () => {
    expect(() => important([f("стиль")])).toThrow("no weight for the error kind «стиль»");
  });

  it("drops the small errors from the metrics of a stored run, the expected ones and the found ones", () => {
    const all = computeMetrics(cases, today);
    const m = metricsAtThreshold(cases, today, 2);
    expect(m.perKind.map((k) => k.kind)).toEqual([
      "добавлено",
      "дубль",
      "пропуск",
      "слиты ракурсы",
      "факт",
    ]);
    // The false alarm of the run was a small «шаблон»; below the threshold it is no alarm.
    expect(all.falseAlarmRate).toBe(1 / 8);
    expect(m.falseAlarmRate).toBe(0);
    expect(m.precision).toBe(1);
    expect(m.recall).toBeCloseTo(10 / 13, 10);
    // The price and time of the run do not change.
    expect(m.priceMicroUsdPerMaterial).toBe(all.priceMicroUsdPerMaterial);
  });

  it("counts every error at the threshold 1", () => {
    expect(metricsAtThreshold(cases, today, 1)).toEqual(computeMetrics(cases, today));
  });

  it("counts a missed error by its weight", () => {
    const { recall, precision } = weightedRates(cases, today);
    // Without weights the recall is 15 of 19. The run misses two «пропуск» (2 each), a «факт» (3) and a «простой русский» (1).
    expect(recall).toBeCloseTo(29 / 37, 10);
    expect(precision).toBeCloseTo(29 / 31, 10);
    expect(weightedRates([], { name: "x", results: [] })).toEqual({
      recall: null,
      precision: null,
    });
  });
});

describe("stop rules", () => {
  const reports = [[f("факт"), f("факт")], [f("факт")], []];

  it("ends the chain at the round where the review is clean", () => {
    expect(stopRound(reports, rule("two rounds"))).toEqual({ round: 2, reason: "clean" });
    expect(stopRound([[], [f("факт")]], rule("two rounds"))).toEqual({ round: 0, reason: "clean" });
  });

  it("ends the chain at the round limit, clean or not", () => {
    expect(stopRound(reports, rule("today: one round"))).toEqual({
      round: 1,
      reason: "round limit",
    });
    expect(stopRound([[], [], []], rule("always two rounds"))).toEqual({
      round: 2,
      reason: "round limit",
    });
  });

  it("ends the chain when a round did not lower the weight of the errors", () => {
    const stuck = [[f("факт")], [f("факт")], []];
    expect(stopRound(stuck, rule("two rounds, stop when stuck"))).toEqual({
      round: 1,
      reason: "no progress",
    });
    // A lighter error is progress: «факт» (3) to «дубль» (2).
    expect(stopRound([[f("факт")], [f("дубль")], []], rule("two rounds, stop when stuck"))).toEqual(
      {
        round: 2,
        reason: "clean",
      },
    );
  });

  it("ends the chain with its last report when the chain is shorter than the rule", () => {
    expect(stopRound([[f("факт")], [f("дубль")]], rule("always two rounds"))).toEqual({
      round: 1,
      reason: "end of chain",
    });
  });

  it("counts only the important errors", () => {
    const small = [[f("факт")], [f("шаблон")], [f("факт")]];
    expect(stopRound(small, rule("two rounds"), 2)).toEqual({ round: 1, reason: "clean" });
    expect(stopRound(small, rule("two rounds"), 1)).toEqual({ round: 2, reason: "round limit" });
  });

  it("refuses a chain with no report", () => {
    expect(() => stopRound([], rule("two rounds"))).toThrow("a chain has no report");
  });
});

describe("stop rules over the stored chains", () => {
  const where = (name: string, threshold?: number) =>
    applyStopRule(chains, stored, rule(name), threshold).map((o) => [o.caseId, o.round, o.reason]);

  it("reports the round where each rule ends each chain", () => {
    expect(where("two rounds")).toEqual([
      ["chain-01-fixed-in-two-rounds", 2, "clean"],
      ["chain-02-clean-then-worse", 1, "clean"],
      ["chain-03-stuck-on-one-error", 2, "round limit"],
    ]);
    expect(where("today: one round")).toEqual([
      ["chain-01-fixed-in-two-rounds", 1, "round limit"],
      ["chain-02-clean-then-worse", 1, "clean"],
      ["chain-03-stuck-on-one-error", 1, "round limit"],
    ]);
  });

  it("stops a stuck chain at the first round with no progress", () => {
    expect(where("two rounds, stop when stuck").at(2)).toEqual([
      "chain-03-stuck-on-one-error",
      1,
      "no progress",
    ]);
  });

  it("gives the same chain another end when the threshold lets a small error count", () => {
    // Round 1 of the second chain holds only a «шаблон» finding: ignored at 2, counted at 1.
    expect(where("two rounds", 1).at(1)).toEqual(["chain-02-clean-then-worse", 2, "round limit"]);
  });

  it("says what the known errors leave at the stop round, and the best round", () => {
    const outcomes = applyStopRule(chains, stored, rule("today: one round"));
    expect(outcomes.map((o) => [o.idealRound, o.leftover])).toEqual([
      [2, 3],
      [1, 0],
      [0, 3],
    ]);
  });

  it("refuses stored reports that do not fit the chains", () => {
    expect(() => applyStopRule(chains, { name: "x", chains: [] }, rule("two rounds"))).toThrow(
      "no reports for the chain",
    );
    const short = { name: "x", chains: chains.map((c) => ({ caseId: c.id, rounds: [[]] })) };
    expect(() => applyStopRule(chains, short, rule("two rounds"))).toThrow(
      "1 reports for 3 versions",
    );
  });
});

describe("pairwise comparison of the version before and after", () => {
  it("takes the version with less important error as the better one", () => {
    const [one, two, three] = chains as [
      (typeof chains)[0],
      (typeof chains)[0],
      (typeof chains)[0],
    ];
    expect(truthOfPair(one, 0, 1)).toBe("after");
    expect(truthOfPair(two, 1, 2)).toBe("before");
    expect(truthOfPair(three, 0, 1)).toBe("same");
  });

  it("counts how often the verdict is the true one, and the price and time of all calls", () => {
    expect(pairwiseMetrics(chains, pairwise)).toEqual({
      pairs: 6,
      agreed: 5,
      agreement: 5 / 6,
      priceMicroUsdPerChain: 8000,
      msPerChain: 6000,
    });
  });

  it("makes the price unknown when one call has no price", () => {
    const [first, ...rest] = pairwise as [PairwiseResult, ...PairwiseResult[]];
    const unpriced = [{ ...first, calls: [{ ...first.calls[0]!, costMicroUsd: null }] }, ...rest];
    expect(pairwiseMetrics(chains, unpriced).priceMicroUsdPerChain).toBeNull();
  });

  it("refuses a run with no result for a chain", () => {
    expect(() => pairwiseMetrics(chains, [])).toThrow("no pairwise result");
  });
});
