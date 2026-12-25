// Offline check of the scoring rules over stored reports: weights and the importance threshold.
// Recorded answers, no model, no key.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DIGEST_KINDS, EDIT_KINDS } from "../../libs/flows/src/review.ts";
import { loadCases } from "./case.ts";
import { type VariantRun, computeMetrics } from "./metrics.ts";
import {
  ERROR_WEIGHTS,
  IMPORTANCE_THRESHOLD,
  important,
  metricsAtThreshold,
  weightedRates,
} from "./scoring.ts";

const recorded = <T>(name: string) =>
  JSON.parse(readFileSync(path.join(import.meta.dirname, "recorded", `${name}.json`), "utf8")) as T;

const today = recorded<VariantRun>("today");
// The recorded answers are a snapshot of the reference set when they were made; a case added later
// has no recorded answer, so the offline checks use the cases of the snapshot.
const cases = loadCases().filter((c) => today.results.some((r) => r.caseId === c.id));
const f = (kind: string) => ({ kind, quote: "q" });

describe("weights and the importance threshold", () => {
  it("name every kind of a finding, and no other", () => {
    expect(Object.keys(ERROR_WEIGHTS).sort()).toEqual(
      [...new Set([...DIGEST_KINDS, ...EDIT_KINDS])].sort(),
    );
  });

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
    expect(m.perKind.map((k) => k.kind)).toEqual(["добавлено", "дубль", "слиты ракурсы", "факт"]);
    // The one false alarm is a small finding: below the threshold it is no alarm.
    expect(all.falseAlarmRate).toBe(1 / 4);
    expect(m.falseAlarmRate).toBe(0);
    expect(m.precision).toBe(1);
    expect(m.recall).toBeCloseTo(5 / 6, 10);
    // The price and time of the run do not change.
    expect(m.priceMicroUsdPerMaterial).toBe(all.priceMicroUsdPerMaterial);
  });

  it("counts every error at the threshold 1", () => {
    expect(metricsAtThreshold(cases, today, 1)).toEqual(computeMetrics(cases, today));
  });

  it("counts a missed error by its weight", () => {
    const { recall, precision } = weightedRates(cases, today);
    // Without weights the recall is 6 of 8. The run misses a «факт» (3) and a «простой русский» (1).
    expect(recall).toBeCloseTo(11 / 15, 10);
    expect(precision).toBeCloseTo(11 / 13, 10);
    expect(weightedRates([], { name: "x", results: [] })).toEqual({
      recall: null,
      precision: null,
    });
  });
});
