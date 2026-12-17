// The text the eval prints: recall and precision for each error kind, the false alarm rate, and the
// price and time of each Material.
import type { ChainCase } from "./case.ts";
import type {
  Analysis,
  Case,
  DroppedFinding,
  Finding,
  VariantMetrics,
  VariantRun,
} from "./metrics.ts";
import { formatPrice, isMatch } from "./metrics.ts";
import {
  ERROR_WEIGHTS,
  type PairwiseMetrics,
  STOP_RULES,
  type StoredChains,
  applyStopRule,
} from "./scoring.ts";
import { DEFAULT_THRESHOLD, type DecisionResult, type Remaining } from "./threshold.ts";

const NONE = "–";
const percent = (rate: number | null) => (rate === null ? NONE : `${(rate * 100).toFixed(0)}%`);
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const sum = (numbers: number[]) => numbers.reduce((total, n) => total + n, 0);

/** Rows of text, the first column on the left and the others on the right. */
function table(header: string[], rows: string[][]): string[] {
  const all = [header, ...rows];
  const widths = header.map((_, i) => Math.max(...all.map((row) => row[i]!.length)));
  return all.map((row) =>
    row
      .map((cell, i) => (i === 0 ? cell.padEnd(widths[i]!) : cell.padStart(widths[i]!)))
      .join("  "),
  );
}

export function formatReport(run: VariantRun, metrics: VariantMetrics, model: string): string {
  const lines = [`Methodologist eval: ${run.name} (${model}), ${run.results.length} Materials`, ""];

  lines.push("Recall and precision for each error kind", "");
  lines.push(
    ...table(
      ["kind", "expected", "found", "recall", "precision"],
      [
        ...metrics.perKind.map((k) => [
          k.kind,
          String(k.expected),
          String(k.found),
          percent(k.recall),
          percent(k.precision),
        ]),
        [
          "all kinds",
          String(sum(metrics.perKind.map((k) => k.expected))),
          String(sum(metrics.perKind.map((k) => k.found))),
          percent(metrics.recall),
          percent(metrics.precision),
        ],
      ],
    ),
  );
  lines.push("", `False alarm rate: ${percent(metrics.falseAlarmRate)} of the clean Materials`, "");

  lines.push("Price and time for each Material", "");
  lines.push(
    ...table(
      ["material", "price", "time", "tokens"],
      run.results.map((r) => {
        const prices = r.calls.map((call) => call.costMicroUsd);
        return [
          r.caseId,
          formatPrice(prices.includes(null) ? null : sum(prices as number[])),
          seconds(sum(r.calls.map((call) => call.ms))),
          String(sum(r.calls.map((call) => call.inputTokens + call.outputTokens))),
        ];
      }),
    ),
  );
  lines.push(
    "",
    `Mean for a Material: ${formatPrice(metrics.priceMicroUsdPerMaterial)}, ${seconds(metrics.msPerMaterial)}, ${Math.round(metrics.tokensPerMaterial)} tokens`,
  );
  return lines.join("\n");
}

const times = (value: number | null, base: number | null) =>
  value === null || base === null || base === 0 ? NONE : `${(value / base).toFixed(2)}×`;

/** The variants side by side, price and time as a multiple of the baseline, and the answer for each limit. */
export function formatComparison(analysis: Analysis): string {
  const { baseline, variants, frontier, recommendations } = analysis;
  const rows = [baseline, ...variants].map((m) => [
    m.name,
    percent(m.recall),
    percent(m.precision),
    m.quality.toFixed(3),
    percent(m.falseAlarmRate),
    formatPrice(m.priceMicroUsdPerMaterial),
    times(m.priceMicroUsdPerMaterial, baseline.priceMicroUsdPerMaterial),
    seconds(m.msPerMaterial),
    times(m.msPerMaterial, baseline.msPerMaterial),
    frontier.includes(m.name) ? "yes" : "no",
  ]);
  return [
    "Variants side by side (price and time are for a Material, all calls counted)",
    "",
    ...table(
      [
        "variant",
        "recall",
        "precision",
        "quality",
        "false alarms",
        "price",
        "× price",
        "time",
        "× time",
        "frontier",
      ],
      rows,
    ),
    "",
    ...recommendations.map(
      (r) => `Limit ${r.limit} (price and time at most ${r.times.toFixed(1)}× today): ${r.answer}`,
    ),
  ].join("\n");
}

const QUOTE_LIMIT = 70;
const shorten = (quote: string) =>
  quote.length > QUOTE_LIMIT ? `${quote.slice(0, QUOTE_LIMIT - 1)}…` : quote;

/** The part «What stays with the Methodologist»: the errors that the variant cannot find. */
function formatRemaining({ expected, uncovered, unreached }: Remaining): string[] {
  const left = sum(uncovered.map((u) => u.errors.length)) + unreached.length;
  return [
    "What stays with the Methodologist",
    "",
    `${left} of ${expected} expected errors. The kinds the variant does not cover:`,
    ...table(
      ["kind", "expected", "Materials"],
      uncovered.map((u) => [
        u.kind,
        String(u.errors.length),
        [...new Set(u.errors.map((e) => e.caseId))].join(", "),
      ]),
    ),
    "",
    unreached.length === 0
      ? "Errors of the covered kinds that no checked claim overlaps: none"
      : `Errors of the covered kinds that no checked claim overlaps: ${unreached.length}`,
    ...unreached.map((e) => `- ${e.caseId} (${e.kind}): ${shorten(e.quote)}`),
  ];
}

/**
 * The block of a decision model, after the table of the variants side by side. It counts the covered
 * kinds only, with `today` over the same kinds. The first lines leave the group `example` out; the
 * line «with examples checked» counts both groups at the same threshold, which the main group sets.
 * Price and time are for a Material, all calls counted, as multiples of `today`. The last part lists
 * what stays with the Methodologist.
 */
export function formatDecisionModel(result: DecisionResult): string {
  const { name, today, todayAll, atDefault, tuned, tuning, withExamples, examples } = result;
  const planted = examples.planted;
  const plantedFound = planted.filter((p) => p.found);
  const row = (label: string, threshold: string, m: VariantMetrics) => [
    label,
    threshold,
    percent(m.recall),
    percent(m.precision),
    percent(m.falseAlarmRate),
  ];
  return [
    `${name} over the kinds it covers: ${result.covers.join(", ")}`,
    "Findings of the group «example» are not counted, except in the line «with examples checked». Today is counted over the same kinds.",
    "",
    ...table(
      ["variant", "threshold", "recall", "precision", "false alarms"],
      [
        row(today.name, NONE, today),
        row(name, DEFAULT_THRESHOLD.toFixed(2), atDefault),
        row(`${name} (tuned)`, tuning.best.threshold.toFixed(2), tuned),
        row(`${name} (with examples checked)`, tuning.best.threshold.toFixed(2), withExamples),
      ],
    ),
    "",
    `Price for a Material: ${formatPrice(tuned.priceMicroUsdPerMaterial)} (${times(tuned.priceMicroUsdPerMaterial, todayAll.priceMicroUsdPerMaterial)} today); time: ${seconds(tuned.msPerMaterial)} (${times(tuned.msPerMaterial, todayAll.msPerMaterial)} today)`,
    `The tuned threshold is optimistic: it is tuned and measured on the same ${result.materials} Materials (accuracy ${percent(tuning.best.accuracy)} over ${tuning.claims} claims). New Materials will do worse. The result at ${DEFAULT_THRESHOLD.toFixed(2)} has no such flaw.`,
    "",
    `With examples checked: the same threshold ${tuning.best.threshold.toFixed(2)}, tuned on the main group only, serves both lines.`,
    `Planted example errors found: ${plantedFound.length} of ${planted.length}${planted.length === 0 ? "" : ` (${planted.map((p) => `${p.caseId}: ${p.found ? "found" : "missed"}`).join(", ")})`}`,
    `False alarms of the examples: ${examples.below} of ${examples.claims} example claims are below the threshold, ${examples.falseClaims} of them match no expected error; clean Materials with a finding: ${examples.flaggedMain} of ${examples.cleanMaterials} without the examples, ${examples.flaggedWithExamples} of ${examples.cleanMaterials} with them`,
    "",
    ...formatRemaining(result.remaining),
  ].join("\n");
}

/** The metrics of the variants when only the important errors count. */
export function formatThreshold(metrics: VariantMetrics[], threshold: number): string {
  return [
    `Only errors with a weight of ${threshold} or more count (weights: ${Object.entries(
      ERROR_WEIGHTS,
    )
      .map(([kind, weight]) => `${kind} ${weight}`)
      .join(", ")})`,
    "",
    ...table(
      ["variant", "recall", "precision", "false alarms"],
      metrics.map((m) => [
        m.name,
        percent(m.recall),
        percent(m.precision),
        percent(m.falseAlarmRate),
      ]),
    ),
  ].join("\n");
}

/** The round where each stop rule ends each chain of versions, and what the known errors leave there. */
export function formatStopRules(
  chains: ChainCase[],
  stored: StoredChains,
  threshold: number,
): string {
  const outcomes = STOP_RULES.map((rule) => ({
    rule,
    ends: applyStopRule(chains, stored, rule, threshold),
  }));
  return [
    `Stop rules over the chains of versions of «${stored.name}» (round: reason; the weight of the errors left)`,
    "",
    ...table(
      ["stop rule", ...chains.map((c) => c.id)],
      [
        ...outcomes.map(({ rule, ends }) => [
          rule.name,
          ...ends.map((o) => `${o.round}: ${o.reason}; ${o.leftover}`),
        ]),
        ["best round", ...outcomes[0]!.ends.map((o) => String(o.idealRound))],
      ],
    ),
  ].join("\n");
}

/** How often the comparison of the version before and after says what the known errors say. */
export function formatPairwise(name: string, metrics: PairwiseMetrics): string {
  return `Pairwise comparison (${name}): ${metrics.agreed} of ${metrics.pairs} pairs right (${percent(metrics.agreement)}); a chain costs ${formatPrice(metrics.priceMicroUsdPerChain)} and ${seconds(metrics.msPerChain)}`;
}

/** Where the eval saves the findings of each case. `.reports/` is ignored by git. */
export const FINDINGS_FILE = ".reports/methodologist-findings.json";

/** One finding in the findings file: what the Methodologist said, and whether the reference expects it. */
interface SavedFinding extends Finding {
  matchesReference: boolean;
}

export interface SavedFindings {
  variants: {
    name: string;
    cases: {
      caseId: string;
      clean: boolean;
      findings: SavedFinding[];
      /** The findings the quote check removed, each with its reason. */
      dropped: DroppedFinding[];
    }[];
  }[];
}

/**
 * The findings of every case of every variant, for the operator to read after a paid run. A finding
 * matches the reference as the metrics count it, so a clean case has no match. The file holds no
 * price, no model call and no key. The findings that the quote check dropped are listed next to the
 * kept ones, with their reasons.
 */
export function findingsFile(cases: Case[], runs: VariantRun[]): SavedFindings {
  const byId = new Map(cases.map((c) => [c.id, c]));
  return {
    variants: runs.map((run) => ({
      name: run.name,
      cases: run.results.map((result) => {
        const reference = byId.get(result.caseId);
        if (!reference)
          throw new Error(`${run.name}: result for the unknown case ${result.caseId}`);
        return {
          caseId: result.caseId,
          clean: reference.clean,
          findings: result.findings.map((f) => ({
            kind: f.kind,
            quote: f.quote,
            matchesReference: reference.expected.some((e) => isMatch(f, e)),
          })),
          dropped: result.dropped ?? [],
        };
      }),
    })),
  };
}
