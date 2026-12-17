// Offline check of the printed report, on the recorded answers of the current Methodologist.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadCases, loadChains } from "./case.ts";
import { PRICE_UNKNOWN, type VariantRun, analyze, computeMetrics } from "./metrics.ts";
import {
  findingsFile,
  formatComparison,
  formatDecisionModel,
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
import { DECISION_KINDS, decisionResult } from "./threshold.ts";

const recorded = (name: string) =>
  JSON.parse(
    readFileSync(path.join(import.meta.dirname, "recorded", `${name}.json`), "utf8"),
  ) as VariantRun;
// The recorded answers are a snapshot of the reference set when they were made; a case added later
// has no recorded answer, so the offline checks use the cases of the snapshot.
const snapshot = new Set(recorded("today").results.map((r) => r.caseId));
const cases = loadCases().filter((c) => snapshot.has(c.id));

describe("formatReport", () => {
  const today = recorded("today");
  const text = formatReport(today, computeMetrics(cases, today), "Qwen/Qwen3.6-27B");

  it("names the variant, the model and the number of Materials", () => {
    expect(text.split("\n")[0]).toBe(
      `Methodologist eval: today (Qwen/Qwen3.6-27B), ${cases.length} Materials`,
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

describe("formatDecisionModel", () => {
  const model = (name: string) =>
    formatDecisionModel(decisionResult(cases, recorded("today"), recorded(name), DECISION_KINDS));
  const jev = model("jev");

  it("names the variant and the kinds it covers", () => {
    expect(jev.split("\n")[0]).toBe("jev over the kinds it covers: факт, добавлено");
  });

  it("says that the group «example» is out of the numbers, and that today has the same kinds", () => {
    expect(jev).toContain(
      "Findings of the group «example» are not counted, except in the line «with examples checked».",
    );
    expect(jev).toContain("Today is counted over the same kinds.");
  });

  it("shows recall, precision and false alarms of today, at 0.50 and at the tuned threshold", () => {
    expect(jev).toMatch(/^variant\s+threshold\s+recall\s+precision\s+false alarms$/m);
    expect(jev).toMatch(/^today\s+–\s+86%\s+100%\s+0%$/m);
    expect(jev).toMatch(/^jev\s+0\.50\s+43%\s+100%\s+0%$/m);
    expect(jev).toMatch(/^jev \(tuned\)\s+0\.25\s+43%\s+100%\s+0%$/m);
  });

  it("shows price and time as multiples of today over the whole set", () => {
    // 126 to 1800 millionths of a dollar for a Material against 3000 of today; 1.0 s against 2.0 s.
    expect(jev).toMatch(
      /^Price for a Material: \$0\.0001 \(0\.05× today\); time: 1\.0 s \(0\.50× today\)$/m,
    );
    expect(model("clef-2")).toMatch(/\(0\.27× today\); time: 0\.7 s \(0\.36× today\)/);
  });

  it("says that the tuned threshold is optimistic, with the number of Materials and claims", () => {
    expect(jev).toContain("The tuned threshold is optimistic");
    expect(jev).toContain(`on the same ${cases.length} Materials`);
    expect(jev).toMatch(/accuracy 100% over \d+ claims/);
  });

  it("shows «price unknown» and no multiple when the price of a call is unknown", () => {
    const run = recorded("jev");
    const unknown = {
      ...run,
      results: run.results.map((r) => ({
        ...r,
        calls: r.calls.map((call) => ({ ...call, costMicroUsd: null })),
      })),
    };
    const text = formatDecisionModel(
      decisionResult(cases, recorded("today"), unknown, DECISION_KINDS),
    );
    expect(text).toContain(`Price for a Material: ${PRICE_UNKNOWN} (– today)`);
    expect(text).not.toContain("$0.0000");
  });

  it("is a block of its own: the table of the variants side by side has no row for it", () => {
    const analysis = analyze(cases, recorded("today"), [recorded("tuned")]);
    const table = formatComparison(analysis);
    expect(table).not.toMatch(/^jev\s/m);
    expect(analysis.frontier).not.toContain("jev");
    expect(jev).not.toMatch(/frontier|Limit [AB]/);
  });
});

describe("formatDecisionModel: examples checked and what stays with the Methodologist", () => {
  const block = (name: string) =>
    formatDecisionModel(decisionResult(cases, recorded("today"), recorded(name), DECISION_KINDS));
  const jev = block("jev");

  it("adds a second line with the same threshold as the tuned one", () => {
    expect(jev).toMatch(/^jev \(tuned\)\s+0\.25\s/m);
    expect(jev).toMatch(/^jev \(with examples checked\)\s+0\.25\s+\d+%\s+\d+%\s+\d+%$/m);
    expect(jev).toContain(
      "the same threshold 0.25, tuned on the main group only, serves both lines",
    );
  });

  it("gives the planted example errors that the check finds, case by case", () => {
    expect(jev).toMatch(
      /^Planted example errors found: \d of 3 \(digest-02-invented-example: (found|missed), digest-13-invented-example-and-missed-rule: (found|missed), edit-04-invented-example: (found|missed)\)$/m,
    );
  });

  it("gives the false alarms that the examples cost", () => {
    expect(jev).toMatch(
      /^False alarms of the examples: \d+ of \d+ example claims are below the threshold, \d+ of them match no expected error; clean Materials with a finding: \d+ of \d+ without the examples, \d+ of \d+ with them$/m,
    );
  });

  it("does not change the lines of the main numbers", () => {
    expect(jev).toMatch(/^today\s+–\s+86%\s+100%\s+0%$/m);
    expect(jev).toMatch(/^jev\s+0\.50\s+43%\s+100%\s+0%$/m);
    expect(jev).toMatch(/^jev \(tuned\)\s+0\.25\s+43%\s+100%\s+0%$/m);
  });

  it("has a part «What stays with the Methodologist» with the five kinds the variant does not cover", () => {
    const part = jev.slice(jev.indexOf("What stays with the Methodologist"));
    expect(part).toMatch(/^\d+ of \d+ expected errors\./m);
    expect(part).toMatch(/^kind\s+expected\s+Materials$/m);
    for (const kind of ["пропуск", "шаблон", "простой русский", "слиты ракурсы", "дубль"])
      expect(part).toMatch(new RegExp(`^${kind}\\s+\\d+\\s+\\S`, "m"));
    expect(part).toContain("Errors of the covered kinds that no checked claim overlaps:");
  });

  it("is in the block of each decision model", () => {
    expect(block("clef-2")).toContain("What stays with the Methodologist");
    expect(block("clef-2")).toContain("clef-2 (with examples checked)");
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

describe("findingsFile", () => {
  const today = recorded("today");
  const saved = findingsFile(cases, [today]);
  const [variant] = saved.variants;

  it("lists every case of the run with the kind and the quote of each finding", () => {
    expect(variant?.name).toBe("today");
    expect(variant?.cases.map((c) => c.caseId)).toEqual(today.results.map((r) => r.caseId));
    for (const [i, result] of today.results.entries())
      expect(variant?.cases[i]?.findings.map(({ kind, quote }) => ({ kind, quote }))).toEqual(
        result.findings,
      );
  });

  it("counts a finding as a match as the metrics do", () => {
    const matches = variant!.cases.flatMap((c) => c.findings).filter((f) => f.matchesReference);
    const metrics = computeMetrics(cases, today);
    expect(matches.length).toBe(metrics.perKind.reduce((total, k) => total + k.foundRight, 0));
  });

  it("matches no finding in a clean case", () => {
    const clean = new Set(cases.filter((c) => c.clean).map((c) => c.id));
    const inClean = variant!.cases.filter((c) => clean.has(c.caseId));
    expect(inClean.length).toBeGreaterThan(0);
    for (const c of inClean) {
      expect(c.clean).toBe(true);
      expect(c.findings.every((f) => !f.matchesReference)).toBe(true);
    }
  });

  it("lists the dropped findings of each case next to the kept ones, with their reasons", () => {
    const dropped = [
      { kind: "факт", quote: "Yo comió", sourceQuote: "ayer comí", reason: "text quote not found" },
    ];
    const [first, ...rest] = today.results;
    const withDropped = { ...today, results: [{ ...first!, dropped }, ...rest] };
    const [v] = findingsFile(cases, [withDropped]).variants;
    expect(v?.cases[0]?.dropped).toEqual(dropped);
    expect(v?.cases[0]?.findings).toEqual(variant?.cases[0]?.findings);
    for (const c of v!.cases.slice(1)) expect(c.dropped).toEqual([]);
  });

  it("throws for a result of an unknown case", () => {
    const stray = { name: "x", results: [{ caseId: "nope", findings: [], calls: [] }] };
    expect(() => findingsFile(cases, [stray])).toThrow(/unknown case nope/);
  });
});
