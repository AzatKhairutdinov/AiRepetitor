// Offline check of the printed report, on the recorded answers of the current Methodologist.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadCases, loadChains } from "./case.ts";
import { PRICE_UNKNOWN, type VariantRun, analyze, computeMetrics } from "./metrics.ts";
import {
  formatComparison,
  formatPairwise,
  formatReport,
  formatStopRules,
  formatThreshold,
} from "./report.ts";
import {
  type PairwiseResult,
  type StoredChains,
  metricsAtThreshold,
  pairwiseMetrics,
} from "./scoring.ts";

const cases = loadCases();
const recorded = (name: string) =>
  JSON.parse(
    readFileSync(path.join(import.meta.dirname, "recorded", `${name}.json`), "utf8"),
  ) as VariantRun;

describe("formatReport", () => {
  const today = recorded("today");
  const text = formatReport(today, computeMetrics(cases, today), "Qwen/Qwen3.5-397B-A17B");

  it("names the variant, the model and the number of Materials", () => {
    expect(text.split("\n")[0]).toBe(
      `Methodologist eval: today (Qwen/Qwen3.5-397B-A17B), ${cases.length} Materials`,
    );
  });

  it("gives recall and precision for each error kind and for all kinds", () => {
    expect(text).toMatch(/^kind\s+expected\s+found\s+recall\s+precision$/m);
    for (const kind of ["факт", "пропуск", "all kinds"]) expect(text).toContain(kind);
    expect(text).toMatch(/^all kinds\s+\d+\s+\d+\s+\d+%\s+\d+%$/m);
  });

  it("gives the false alarm rate", () => {
    expect(text).toMatch(/^False alarm rate: \d+% of the clean Materials$/m);
  });

  it("gives the price and the time of each Material, and the mean", () => {
    for (const c of cases) expect(text).toContain(c.id);
    expect(text).toMatch(/^digest-01-clean-indefinido\s+\$0\.0030\s+2\.0 s\s+5500$/m);
    expect(text).toContain("Mean for a Material: $0.0030, 2.0 s, 5500 tokens");
  });

  it("shows «price unknown» for a model with no price, never $0", () => {
    const unpriced = recorded("unpriced");
    const unknown = formatReport(unpriced, computeMetrics(cases, unpriced), "vendor/unlisted");
    expect(unknown).toContain(PRICE_UNKNOWN);
    expect(unknown).not.toContain("$0.0000");
  });
});

describe("formatComparison", () => {
  const run = recorded;
  const analysis = analyze(cases, run("today"), [run("tuned"), run("double"), run("unpriced")]);
  const text = formatComparison(analysis);

  it("shows each variant with its price and time as a multiple of the baseline", () => {
    expect(text).toMatch(/^today\s.*\s1\.00×\s+2\.0 s\s+1\.00×\s+no$/m);
    expect(text).toMatch(/^tuned\s.*\s1\.00×\s+2\.0 s\s+1\.00×\s+yes$/m);
    expect(text).toMatch(/^double\s.*\s\$0\.0050\s+1\.67×\s+4\.0 s\s+2\.00×/m);
  });

  it("shows «price unknown» and no multiple for a model with no price", () => {
    expect(text).toMatch(/^unpriced\s.*price unknown\s+–\s/m);
  });

  it("gives the answer for each limit", () => {
    expect(text).toContain("Limit A (price and time at most 1.0× today): tuned");
    expect(text).toContain("Limit B (price and time at most 2.0× today): ");
  });
});

describe("formatThreshold", () => {
  it("names the weights and the metrics of the important errors", () => {
    const text = formatThreshold([metricsAtThreshold(cases, recorded("today"), 2)], 2);
    expect(text).toContain("Only errors with a weight of 2 or more count");
    expect(text).toContain("факт 3");
    expect(text).toMatch(/^today\s+77%\s+100%\s+0%$/m);
  });
});

describe("formatStopRules and formatPairwise", () => {
  const chains = loadChains();
  const stored = JSON.parse(
    readFileSync(path.join(import.meta.dirname, "recorded", "chains.json"), "utf8"),
  ) as StoredChains;

  it("shows the round and the reason of each stop rule for each chain", () => {
    const text = formatStopRules(chains, stored, 2);
    expect(text).toMatch(/^two rounds\s+2: clean; 0\s+1: clean; 0\s+2: round limit; 3$/m);
    expect(text).toMatch(/^two rounds, stop when stuck\s.*1: no progress; 3$/m);
    expect(text).toMatch(/^best round\s+2\s+1\s+0$/m);
  });

  it("gives the share of pairs that the comparison got right", () => {
    const { results } = JSON.parse(
      readFileSync(path.join(import.meta.dirname, "recorded", "pairwise.json"), "utf8"),
    ) as { results: PairwiseResult[] };
    expect(formatPairwise("pairwise", pairwiseMetrics(chains, results))).toBe(
      "Pairwise comparison (pairwise): 5 of 6 pairs right (83%); a chain costs $0.0080 and 6.0 s",
    );
  });
});
