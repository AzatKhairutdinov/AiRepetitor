// The text the eval prints: recall and precision for each error kind, the false alarm rate, and the
// price and time of each Material.
import type { VariantMetrics, VariantRun } from "./metrics.ts";
import { formatPrice } from "./metrics.ts";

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
