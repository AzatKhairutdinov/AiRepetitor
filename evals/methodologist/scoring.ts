// Scoring rules over stored reports: error weights, the importance threshold, and the stop rules of a
// chain of revision rounds. Pure: they read the findings a variant stored, never call a model, and
// never touch the pipeline.
import type { ChainCase } from "./case.ts";
import {
  type Call,
  type Case,
  type Finding,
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

const sum = (numbers: number[]) => numbers.reduce((total, n) => total + n, 0);
const weightSum = (errors: readonly Finding[], weights: Weights) =>
  sum(errors.map((e) => weightOf(e.kind, weights)));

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

/**
 * When a chain of revision rounds ends. Round 0 is the review of the draft, round 1 the review after
 * the first revision, and so on.
 */
export interface StopRule {
  name: string;
  /** The chain ends at this round at the latest. */
  maxRounds: number;
  /** End as soon as a review holds no important error. */
  whenClean: boolean;
  /** End when a revision did not lower the weight of the important errors. */
  whenNoProgress: boolean;
}

/** «today» is the pipeline now: one revision round, and no round at all for a clean draft. */
export const STOP_RULES: readonly StopRule[] = [
  { name: "today: one round", maxRounds: 1, whenClean: true, whenNoProgress: false },
  { name: "two rounds", maxRounds: 2, whenClean: true, whenNoProgress: false },
  { name: "two rounds, stop when stuck", maxRounds: 2, whenClean: true, whenNoProgress: true },
  { name: "always two rounds", maxRounds: 2, whenClean: false, whenNoProgress: false },
];

type StopReason = "clean" | "no progress" | "round limit" | "end of chain";

interface Stop {
  /** The round where the rule ends the chain. */
  round: number;
  reason: StopReason;
}

/**
 * The round where a stop rule ends a chain, from the findings stored for each round. Only the
 * important errors count. When the chain is shorter than the rule needs, it ends with the chain.
 */
export function stopRound(
  reports: readonly (readonly Finding[])[],
  rule: StopRule,
  threshold: number = IMPORTANCE_THRESHOLD,
  weights: Weights = ERROR_WEIGHTS,
): Stop {
  if (reports.length === 0) throw new Error("a chain has no report");
  let previous = Infinity;
  for (const [round, findings] of reports.entries()) {
    const kept = important(findings, threshold, weights);
    const weight = weightSum(kept, weights);
    if (rule.whenClean && kept.length === 0) return { round, reason: "clean" };
    if (rule.whenNoProgress && round > 0 && weight >= previous)
      return { round, reason: "no progress" };
    if (round >= rule.maxRounds) return { round, reason: "round limit" };
    previous = weight;
  }
  return { round: reports.length - 1, reason: "end of chain" };
}

/** The findings of a review of each version of each chain, as a run stored them. */
export interface StoredChains {
  name: string;
  chains: { caseId: string; rounds: Finding[][] }[];
}

interface StopOutcome extends Stop {
  caseId: string;
  /** The earliest round whose version holds the least important error. */
  idealRound: number;
  /** Weight of the important errors that the version of the stop round still holds. */
  leftover: number;
}

/** Weight of the important errors that are known to be in a version of a chain. */
function leftoverOf(chain: ChainCase, round: number, threshold: number, weights: Weights): number {
  return weightSum(important(chain.versions[round]!.expected, threshold, weights), weights);
}

/** The earliest round whose version holds the least important error: no later round is worth its cost. */
function idealRound(chain: ChainCase, threshold: number, weights: Weights): number {
  const leftovers = chain.versions.map((_, round) => leftoverOf(chain, round, threshold, weights));
  return leftovers.indexOf(Math.min(...leftovers));
}

/** Where a stop rule ends each chain, against the round that the known errors say is the right one. */
export function applyStopRule(
  chains: ChainCase[],
  stored: StoredChains,
  rule: StopRule,
  threshold: number = IMPORTANCE_THRESHOLD,
  weights: Weights = ERROR_WEIGHTS,
): StopOutcome[] {
  return chains.map((chain) => {
    const report = stored.chains.find((s) => s.caseId === chain.id);
    if (!report) throw new Error(`${stored.name}: no reports for the chain ${chain.id}`);
    if (report.rounds.length !== chain.versions.length)
      throw new Error(
        `${stored.name}: ${chain.id} has ${report.rounds.length} reports for ${chain.versions.length} versions`,
      );
    const stop = stopRound(report.rounds, rule, threshold, weights);
    return {
      caseId: chain.id,
      ...stop,
      idealRound: idealRound(chain, threshold, weights),
      leftover: leftoverOf(chain, stop.round, threshold, weights),
    };
  });
}

/** What a pairwise comparison says of two versions: the one before, the one after, or neither. */
export type Verdict = "before" | "after" | "same";

/** The version that holds less important error is better; equal weights make the pair «same». */
export function truthOfPair(
  chain: ChainCase,
  from: number,
  to: number,
  threshold: number = IMPORTANCE_THRESHOLD,
  weights: Weights = ERROR_WEIGHTS,
): Verdict {
  const before = leftoverOf(chain, from, threshold, weights);
  const after = leftoverOf(chain, to, threshold, weights);
  return before === after ? "same" : after < before ? "after" : "before";
}

/** What a pairwise variant answered for one chain: a verdict for each pair, and every call it took. */
export interface PairwiseResult {
  caseId: string;
  pairs: { from: number; to: number; verdict: Verdict }[];
  calls: Call[];
}

export interface PairwiseMetrics {
  pairs: number;
  /** Pairs where the verdict is the one the known errors give. */
  agreed: number;
  agreement: number | null;
  /** Mean over the chains, all calls counted. Null when any call has no price. */
  priceMicroUsdPerChain: number | null;
  msPerChain: number;
}

/** How often the pairwise comparison of the version before and after says what the known errors say. */
export function pairwiseMetrics(
  chains: ChainCase[],
  results: PairwiseResult[],
  threshold: number = IMPORTANCE_THRESHOLD,
  weights: Weights = ERROR_WEIGHTS,
): PairwiseMetrics {
  let pairs = 0;
  let agreed = 0;
  const prices: (number | null)[] = [];
  for (const chain of chains) {
    const result = results.find((r) => r.caseId === chain.id);
    if (!result) throw new Error(`no pairwise result for the chain ${chain.id}`);
    for (const { from, to, verdict } of result.pairs) {
      pairs++;
      if (verdict === truthOfPair(chain, from, to, threshold, weights)) agreed++;
    }
    prices.push(
      result.calls.some((call) => call.costMicroUsd === null)
        ? null
        : sum(result.calls.map((call) => call.costMicroUsd ?? 0)),
    );
  }
  return {
    pairs,
    agreed,
    agreement: pairs === 0 ? null : agreed / pairs,
    priceMicroUsdPerChain: prices.includes(null) ? null : sum(prices as number[]) / chains.length,
    msPerChain: sum(results.flatMap((r) => r.calls.map((call) => call.ms))) / chains.length,
  };
}
