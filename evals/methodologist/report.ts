// The text the eval prints: recall and precision for each error kind, the false alarm rate, and the
// price and time of each Material.
import type { ChainCase } from "./case.ts";
import type { Analysis, Case, Finding, VariantMetrics, VariantRun } from "./metrics.ts";
import { formatPrice, isMatch } from "./metrics.ts";
import {
  ERROR_WEIGHTS,
  type PairwiseMetrics,
  STOP_RULES,
  type StoredChains,
  applyStopRule,
} from "./scoring.ts";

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
    cases: { caseId: string; clean: boolean; findings: SavedFinding[] }[];
  }[];
}

/**
 * The findings of every case of every variant, for the operator to read after a paid run. A finding
 * matches the reference as the metrics count it, so a clean case has no match. The file holds no
 * price, no model call and no key.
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
        };
      }),
    })),
  };
}
