// The threshold of a decision model. A model gives each claim a probability that the text confirms it;
// a claim below the threshold becomes a finding. The probabilities of a run are stored, so the eval
// can move the threshold and list the findings again without a second paid call. Pure functions.
import type { MethodologistCase } from "./case.ts";
import {
  type CheckedClaim,
  type Finding,
  type VariantMetrics,
  type VariantRun,
  computeMetrics,
  quotesOverlap,
} from "./metrics.ts";

/** The threshold of a run: the findings of the run are those below it. The report shows it next to the tuned one. */
export const DEFAULT_THRESHOLD = 0.5;

/** The thresholds the eval tries: 0.05 to 0.95 in steps of 0.05. */
export const THRESHOLD_GRID: readonly number[] = Array.from({ length: 19 }, (_, i) => (i + 1) / 20);

/** The kinds a decision model covers, and the only kinds its findings have. */
export const DECISION_KINDS: readonly string[] = ["факт", "добавлено"];

/**
 * The kind of the findings of a decision model: «факт» for a Digest, «добавлено» for an edit. It is the
 * only kind the variant covers, so an expected error of another kind is not one of its claims.
 */
export const findingKind = (c: Pick<MethodologistCase, "type">): string =>
  c.type === "digest" ? "факт" : "добавлено";

/** The claims of a case that the findings of a threshold may come from. */
export type Groups = "main" | "all";

/** What a case holds for the tuning: the case and the claims that were asked for it. */
export interface GroundedCase {
  case: MethodologistCase;
  grounding: CheckedClaim[];
}

/** The findings of a case at a threshold: one for each claim of the groups below the threshold. */
export function findingsAtThreshold(
  c: MethodologistCase,
  grounding: CheckedClaim[],
  threshold: number,
  groups: Groups = "main",
): Finding[] {
  const kind = findingKind(c);
  return grounding
    .filter((g) => (groups === "all" || g.group === "main") && g.probability < threshold)
    .map((g) => ({ kind, quote: g.quote }));
}

/** A claim is wrong when its quote overlaps an expected error of the kind the variant covers. */
const isWrong = (c: MethodologistCase, claim: CheckedClaim): boolean =>
  c.expected.some((e) => e.kind === findingKind(c) && quotesOverlap(claim.quote, e.quote));

/** One try of the tuning: the share of the claims of the main group that the threshold judges right. */
export interface ThresholdScore {
  threshold: number;
  accuracy: number;
}

export interface Tuning {
  /** The best threshold: the highest accuracy, and the lower threshold on a tie. */
  best: ThresholdScore;
  /** Every threshold of the grid, in order. */
  grid: ThresholdScore[];
  /** The claims of the main group that the accuracy counts. */
  claims: number;
}

/**
 * Picks the threshold with the best accuracy over the claims of the main group. A claim below the
 * threshold is judged wrong; the judgment is right when the claim is wrong in the reference set. On a
 * tie the lower threshold wins: fewer false alarms. Claims of the group `example` do not enter.
 */
export function tuneThreshold(grounded: GroundedCase[]): Tuning {
  const claims = grounded.flatMap(({ case: c, grounding }) =>
    grounding
      .filter((g) => g.group === "main")
      .map((g) => ({ probability: g.probability, wrong: isWrong(c, g) })),
  );
  if (claims.length === 0) throw new Error("no claim of the main group: nothing to tune");
  const grid = THRESHOLD_GRID.map((threshold) => ({
    threshold,
    accuracy:
      claims.filter((claim) => claim.probability < threshold === claim.wrong).length /
      claims.length,
  }));
  const best = grid.reduce((a, b) => (b.accuracy > a.accuracy ? b : a));
  return { best, grid, claims: claims.length };
}

/** The grounded cases of a run of a decision model: each case with the claims that were asked for it. */
function groundedCases(cases: MethodologistCase[], run: VariantRun): GroundedCase[] {
  const results = new Map(run.results.map((r) => [r.caseId, r]));
  return cases.map((c) => {
    const grounding = results.get(c.id)?.grounding;
    if (!grounding) throw new Error(`${run.name}: no stored claims for ${c.id}`);
    return { case: c, grounding };
  });
}

/** The same run with the findings of the main group at another threshold. The calls stay as they were. */
function runAtThreshold(
  cases: MethodologistCase[],
  run: VariantRun,
  threshold: number,
): VariantRun {
  const byId = new Map(cases.map((c) => [c.id, c]));
  return {
    ...run,
    results: run.results.map((r) => ({
      ...r,
      findings: findingsAtThreshold(byId.get(r.caseId)!, r.grounding ?? [], threshold),
    })),
  };
}

/** What the report shows of a decision model: the model and `today` over the covered kinds, at two thresholds. */
export interface DecisionResult {
  name: string;
  covers: readonly string[];
  /** The Materials of the set. */
  materials: number;
  /** The baseline over the covered kinds. */
  today: VariantMetrics;
  /** The baseline over every kind: its price and time are the unit of the multiples. */
  todayAll: VariantMetrics;
  atDefault: VariantMetrics;
  tuned: VariantMetrics;
  tuning: Tuning;
}

/**
 * The metrics of a decision model over the kinds it covers, at the threshold 0.5 and at the tuned one.
 * The findings of the group `example` are in no number. The run needs the stored claims of every case.
 */
export function decisionResult(
  cases: MethodologistCase[],
  baseline: VariantRun,
  run: VariantRun,
  covers: readonly string[],
): DecisionResult {
  const tuning = tuneThreshold(groundedCases(cases, run));
  return {
    name: run.name,
    covers,
    materials: cases.length,
    today: computeMetrics(cases, baseline, covers),
    todayAll: computeMetrics(cases, baseline),
    atDefault: computeMetrics(cases, runAtThreshold(cases, run, DEFAULT_THRESHOLD), covers),
    tuned: computeMetrics(cases, runAtThreshold(cases, run, tuning.best.threshold), covers),
    tuning,
  };
}
