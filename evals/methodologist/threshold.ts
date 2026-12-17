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

const sum = (numbers: number[]) => numbers.reduce((total, n) => total + n, 0);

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

/** The same run with the findings of the groups at another threshold. The calls stay as they were. */
function runAtThreshold(
  cases: MethodologistCase[],
  run: VariantRun,
  threshold: number,
  groups: Groups = "main",
): VariantRun {
  const byId = new Map(cases.map((c) => [c.id, c]));
  return {
    ...run,
    results: run.results.map((r) => ({
      ...r,
      findings: findingsAtThreshold(byId.get(r.caseId)!, r.grounding ?? [], threshold, groups),
    })),
  };
}

/** The injection of the errors that the group `example` is for: a made-up example. */
const PLANTED_EXAMPLE = "invented-example";

/** What the check of the made-up examples finds and costs, at the threshold tuned on the main group. */
export interface ExamplesCheck {
  /** The expected errors planted as a made-up example, and if a claim of the group `example` finds each. */
  planted: { caseId: string; quote: string; found: boolean }[];
  /** The claims of the group `example`, and how many of them are below the threshold. */
  claims: number;
  below: number;
  /** Claims of the group `example` below the threshold that match no expected error: false alarms. */
  falseClaims: number;
  /** The Materials with no expected error of the covered kinds, and how many of them get a finding. */
  cleanMaterials: number;
  flaggedMain: number;
  flaggedWithExamples: number;
}

/** An expected error and where it sits. */
export interface RemainingError {
  caseId: string;
  kind: string;
  quote: string;
}

/** The errors that the variant leaves to the Methodologist. */
export interface Remaining {
  /** Every expected error of the set. */
  expected: number;
  /** The kinds the variant does not cover, in the order of the set, each with its expected errors. */
  uncovered: { kind: string; errors: RemainingError[] }[];
  /** Expected errors of a covered kind that no checked claim of that kind overlaps. */
  unreached: RemainingError[];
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
  /** The metrics at the tuned threshold when the findings of the group `example` count too. */
  withExamples: VariantMetrics;
  examples: ExamplesCheck;
  remaining: Remaining;
}

/** The stored claims of each case of a run, in a lookup by case. */
function claimsOf(run: VariantRun): (c: MethodologistCase) => CheckedClaim[] {
  const results = new Map(run.results.map((r) => [r.caseId, r.grounding ?? []]));
  return (c) => results.get(c.id) ?? [];
}

function examplesCheck(
  cases: MethodologistCase[],
  run: VariantRun,
  covers: readonly string[],
  threshold: number,
): ExamplesCheck {
  const claims = claimsOf(run);
  const examplesOf = (c: MethodologistCase) => claims(c).filter((g) => g.group === "example");
  const below = (g: CheckedClaim) => g.probability < threshold;
  const clean = cases.filter((c) => !c.expected.some((e) => covers.includes(e.kind)));
  const flagged = (c: MethodologistCase, groups: Groups) =>
    findingsAtThreshold(c, claims(c), threshold, groups).length > 0;
  return {
    planted: cases.flatMap((c) =>
      c.expected
        .filter((e) => e.injection === PLANTED_EXAMPLE && e.kind === findingKind(c))
        .map((e) => ({
          caseId: c.id,
          quote: e.quote,
          found: examplesOf(c).some((g) => below(g) && quotesOverlap(g.quote, e.quote)),
        })),
    ),
    claims: sum(cases.map((c) => examplesOf(c).length)),
    below: sum(cases.map((c) => examplesOf(c).filter(below).length)),
    falseClaims: sum(
      cases.map((c) => examplesOf(c).filter((g) => below(g) && !isWrong(c, g)).length),
    ),
    cleanMaterials: clean.length,
    flaggedMain: clean.filter((c) => flagged(c, "main")).length,
    flaggedWithExamples: clean.filter((c) => flagged(c, "all")).length,
  };
}

/**
 * What stays with the Methodologist: the expected errors of the kinds the variant does not cover, and
 * those of a covered kind that no checked claim overlaps. A claim reaches an error only when it has the
 * kind of the variant's findings, as in the metrics: an expected «факт» of an edit stays too.
 */
function remainingErrors(
  cases: MethodologistCase[],
  run: VariantRun,
  covers: readonly string[],
): Remaining {
  const claims = claimsOf(run);
  const uncovered = new Map<string, RemainingError[]>();
  const unreached: RemainingError[] = [];
  let expected = 0;
  for (const c of cases)
    for (const e of c.expected) {
      expected++;
      const error = { caseId: c.id, kind: e.kind, quote: e.quote };
      if (!covers.includes(e.kind))
        uncovered.set(e.kind, [...(uncovered.get(e.kind) ?? []), error]);
      else if (e.kind !== findingKind(c) || !claims(c).some((g) => quotesOverlap(g.quote, e.quote)))
        unreached.push(error);
    }
  return {
    expected,
    uncovered: [...uncovered].map(([kind, errors]) => ({ kind, errors })),
    unreached,
  };
}

/**
 * The metrics of a decision model over the kinds it covers, at the threshold 0.5 and at the tuned one.
 * The findings of the group `example` are in no number of those two. One more set of numbers counts
 * them, at the tuned threshold, which the main group alone sets. The run needs the stored claims of
 * every case.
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
    withExamples: computeMetrics(
      cases,
      runAtThreshold(cases, run, tuning.best.threshold, "all"),
      covers,
    ),
    examples: examplesCheck(cases, run, covers, tuning.best.threshold),
    remaining: remainingErrors(cases, run, covers),
  };
}
