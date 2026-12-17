// The threshold of a decision model. A model gives each claim a probability that the text confirms it;
// a claim below the threshold becomes a finding. The probabilities of a run are stored, so the eval
// can move the threshold and list the findings again without a second paid call. Pure functions.
import type { MethodologistCase } from "./case.ts";
import type { Claim, ClaimGroup } from "./claims.ts";
import type { Finding } from "./metrics.ts";
import { quotesOverlap } from "./metrics.ts";

/** A claim that was asked, with the probability that the text confirms it. */
export interface CheckedClaim {
  id: string;
  kind: Claim["kind"];
  group: ClaimGroup;
  quote: string;
  text: string;
  probability: number;
}

/** The thresholds the eval tries: 0.05 to 0.95 in steps of 0.05. */
export const THRESHOLD_GRID: readonly number[] = Array.from({ length: 19 }, (_, i) => (i + 1) / 20);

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
