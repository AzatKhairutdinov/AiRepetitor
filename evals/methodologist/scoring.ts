// Scoring rules over stored reports: error weights and the importance threshold. Pure: they read the
// findings a variant stored, never call a model, and never touch the pipeline.
import {
  type Case,
  type VariantMetrics,
  type VariantRun,
  computeMetrics,
  isMatch,
} from "./metrics.ts";

/**
 * How much an error of a kind matters, 1 to 3. A wrong rule or example teaches the Learner something
 * false, so «факт» weighs most. A lost rule, a doubled or merged Entry or an unasked addition spoils the
 * Textbook but not the lesson. A break of the Template or of Простой русский is a matter of form.
 */
export const ERROR_WEIGHTS: Readonly<Record<string, number>> = {
  факт: 3,
  пропуск: 2,
  добавлено: 2,
  дубль: 2,
  "слиты ракурсы": 2,
  шаблон: 1,
  "простой русский": 1,
};

/** An error is important when its weight is at least this. The errors below it are ignored. */
export const IMPORTANCE_THRESHOLD = 2;

type Weights = Readonly<Record<string, number>>;

function weightOf(kind: string, weights: Weights): number {
  const weight = weights[kind];
  if (weight === undefined) throw new Error(`no weight for the error kind «${kind}»`);
  return weight;
}

/** The errors whose weight reaches the threshold; the others are ignored. */
export function important<T extends { kind: string }>(
  errors: readonly T[],
  threshold: number = IMPORTANCE_THRESHOLD,
  weights: Weights = ERROR_WEIGHTS,
): T[] {
  return errors.filter((e) => weightOf(e.kind, weights) >= threshold);
}

/**
 * The metrics of a stored run when only the important errors count: below the threshold, neither the
 * expected errors nor the findings are counted. A case that holds only small errors becomes clean.
 */
export function metricsAtThreshold(
  cases: Case[],
  run: VariantRun,
  threshold: number = IMPORTANCE_THRESHOLD,
  weights: Weights = ERROR_WEIGHTS,
): VariantMetrics {
  const kept = cases.map((c) => {
    const expected = important(c.expected, threshold, weights);
    return { ...c, expected, clean: expected.length === 0 };
  });
  const results = run.results.map((r) => ({
    ...r,
    findings: important(r.findings, threshold, weights),
  }));
  return computeMetrics(kept, { ...run, results });
}

/** Recall and precision with each error counted by its weight; null when there is nothing to divide. */
export function weightedRates(
  cases: Case[],
  run: VariantRun,
  weights: Weights = ERROR_WEIGHTS,
): { recall: number | null; precision: number | null } {
  let foundWeight = 0;
  let expectedWeight = 0;
  let rightWeight = 0;
  let reportedWeight = 0;
  for (const c of cases) {
    const result = run.results.find((r) => r.caseId === c.id);
    if (!result) throw new Error(`${run.name}: no result for ${c.id}`);
    for (const e of c.expected) {
      expectedWeight += weightOf(e.kind, weights);
      if (result.findings.some((f) => isMatch(f, e))) foundWeight += weightOf(e.kind, weights);
    }
    for (const f of result.findings) {
      reportedWeight += weightOf(f.kind, weights);
      if (c.expected.some((e) => isMatch(f, e))) rightWeight += weightOf(f.kind, weights);
    }
  }
  return {
    recall: expectedWeight === 0 ? null : foundWeight / expectedWeight,
    precision: reportedWeight === 0 ? null : rightWeight / reportedWeight,
  };
}
