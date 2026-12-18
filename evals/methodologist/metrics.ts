// Metrics of the Methodologist eval: turns the findings a variant returned for each case into recall,
// precision, false alarms, price and time, builds the Pareto frontier of quality and price, and picks one
// recommendation for each limit. Pure: no model call, no file, no network.
import type { MethodologistCase } from "./case.ts";
import type { Claim, ClaimGroup } from "./claims.ts";

/** What the report shows for a price that no table knows. Never 0. */
export const PRICE_UNKNOWN = "price unknown";
/** The answer of a limit when no variant beats the baseline inside it. */
export const KEEP_TODAYS = "keep today's Methodologist";

/** The baseline is the run of the current Methodologist on the same set. */
export type Case = Pick<MethodologistCase, "id" | "clean" | "expected">;

/** One error the Methodologist reported: the kind the prompt names and the quote that locates it. */
export interface Finding {
  kind: string;
  quote: string;
}

/** A finding that the quote check dropped, with the reason the Check Report gives. */
export interface DroppedFinding extends Finding {
  /** The quote of the source texts, as the model gave it; «факт» and «пропуск» carry one. */
  sourceQuote?: string;
  reason: string;
}

/** One model call. A variant with several calls (a check, a vote) stores each of them. */
export interface Call {
  inputTokens: number;
  outputTokens: number;
  ms: number;
  /** Millionths of a dollar, as `costMicroUsd` of the API gives; null when the model has no price. */
  costMicroUsd: number | null;
}

/** A claim that a decision model was asked about, with the probability that the text confirms it. */
export interface CheckedClaim {
  id: string;
  kind: Claim["kind"];
  group: ClaimGroup;
  quote: string;
  text: string;
  probability: number;
}

/**
 * What a variant returned for one case: its final findings, and every call it took to get them. A
 * decision model also stores every claim it checked, so that a later step can move the threshold
 * with no second call. Such a case may hold no call: a work with no claim has nothing to ask.
 * `dropped` lists the findings that the quote check of the Methodologist removed before `findings`.
 */
export interface CaseResult {
  caseId: string;
  findings: Finding[];
  dropped?: DroppedFinding[];
  /** The `fix` text of each kept finding: Russian text of the Methodologist, which the rules count (rules.ts). */
  fixes?: string[];
  calls: Call[];
  grounding?: CheckedClaim[];
}

/** All results of one variant, one for each case of the set. */
export interface VariantRun {
  name: string;
  results: CaseResult[];
}

/** Recall and precision of one error kind. A rate with nothing to divide is null. */
interface KindScore {
  kind: string;
  /** Expected errors of the kind, and how many of them a finding matched. */
  expected: number;
  expectedFound: number;
  /** Findings of the kind, and how many of them match an expected error. */
  found: number;
  foundRight: number;
  recall: number | null;
  precision: number | null;
}

export interface VariantMetrics {
  name: string;
  perKind: KindScore[];
  /** Over all kinds together. */
  recall: number | null;
  precision: number | null;
  /**
   * One value for the Pareto frontier and the recommendation: the mean over the kinds of the F1 of
   * the kind's recall and precision. A kind with no expected error, or no finding, has an F1 of 0,
   * so a finding of a kind that nobody expected costs quality. Between 0 and 1.
   */
  quality: number;
  /** Share of the clean cases with at least one finding; null when the set has no clean case. */
  falseAlarmRate: number | null;
  /** Mean over the cases, all calls of a case counted. Null when any call has no price. */
  priceMicroUsdPerMaterial: number | null;
  msPerMaterial: number;
  tokensPerMaterial: number;
}

interface Recommendation {
  limit: "A" | "B";
  /** The limit: price and time per Material at most this many times the baseline. */
  times: number;
  /** The name of the best variant inside the limit, or `KEEP_TODAYS`. */
  answer: string;
}

export interface Analysis {
  baseline: VariantMetrics;
  variants: VariantMetrics[];
  /** Baseline and variants on the frontier of quality and price, cheapest first. */
  frontier: string[];
  recommendations: Recommendation[];
}

const LIMITS = [
  { limit: "A", times: 1.0 },
  { limit: "B", times: 2.0 },
] as const;

const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** Length of the longest run of words that both lists share. */
function longestCommonRun(a: string[], b: string[]): number {
  let best = 0;
  let previous = Array.from({ length: b.length + 1 }, () => 0);
  for (const wordA of a) {
    const row = Array.from({ length: b.length + 1 }, () => 0);
    for (const [j, wordB] of b.entries()) {
      if (wordA === wordB) {
        row[j + 1] = previous[j]! + 1;
        best = Math.max(best, row[j + 1]!);
      }
    }
    previous = row;
  }
  return best;
}

/**
 * Two quotes overlap when they share a run of words that is at least half of the shorter quote. Case
 * and punctuation do not count. A quote cut short, or one with a little more around it, still matches.
 */
export function quotesOverlap(a: string, b: string): boolean {
  const wordsA = words(a);
  const wordsB = words(b);
  const shorter = Math.min(wordsA.length, wordsB.length);
  return shorter > 0 && longestCommonRun(wordsA, wordsB) * 2 >= shorter;
}

/** A found error counts for an expected one when the kind is equal and the quotes overlap. */
export function isMatch(found: Finding, expected: Finding): boolean {
  return found.kind === expected.kind && quotesOverlap(found.quote, expected.quote);
}

const rate = (part: number, whole: number) => (whole === 0 ? null : part / whole);

function f1(score: Pick<KindScore, "recall" | "precision">): number {
  const { recall, precision } = score;
  if (recall === null || precision === null || recall + precision === 0) return 0;
  return (2 * recall * precision) / (recall + precision);
}

const sum = (numbers: number[]) => numbers.reduce((total, n) => total + n, 0);

/** The caller gets one result for each case, no more and no less: a gap would flatter the variant. */
function resultsByCase(cases: Case[], run: VariantRun): Map<string, CaseResult> {
  const known = new Set(cases.map((c) => c.id));
  const results = new Map<string, CaseResult>();
  for (const result of run.results) {
    if (!known.has(result.caseId))
      throw new Error(`${run.name}: result for the unknown case ${result.caseId}`);
    if (results.has(result.caseId))
      throw new Error(`${run.name}: two results for the case ${result.caseId}`);
    if (result.calls.length === 0 && !result.grounding)
      throw new Error(`${run.name}: ${result.caseId} has no call`);
    results.set(result.caseId, result);
  }
  const missing = cases.filter((c) => !results.has(c.id)).map((c) => c.id);
  if (missing.length > 0) throw new Error(`${run.name}: no result for ${missing.join(", ")}`);
  return results;
}

/**
 * Recall, precision, false alarms, price and time of a run. With `kinds` only errors and findings of
 * those kinds count, and a Material is clean when it has no expected error of those kinds. Price and
 * time always count every call: the variant makes them whatever the kinds.
 */
export function computeMetrics(
  cases: Case[],
  run: VariantRun,
  kinds?: readonly string[],
): VariantMetrics {
  const results = resultsByCase(cases, run);
  const counts = new Map<string, Omit<KindScore, "kind" | "recall" | "precision">>();
  const counted = (kind: string) => !kinds || kinds.includes(kind);
  const count = (kind: string) => {
    let c = counts.get(kind);
    if (!c) counts.set(kind, (c = { expected: 0, expectedFound: 0, found: 0, foundRight: 0 }));
    return c;
  };
  for (const kind of kinds ?? []) count(kind);
  let cleanCases = 0;
  let falseAlarms = 0;
  const prices: (number | null)[] = [];
  for (const c of cases) {
    const result = results.get(c.id)!;
    const expectedHere = c.expected.filter((e) => counted(e.kind));
    const foundHere = result.findings.filter((f) => counted(f.kind));
    for (const expected of expectedHere) {
      count(expected.kind).expected++;
      if (foundHere.some((f) => isMatch(f, expected))) count(expected.kind).expectedFound++;
    }
    for (const finding of foundHere) {
      count(finding.kind).found++;
      if (expectedHere.some((e) => isMatch(finding, e))) count(finding.kind).foundRight++;
    }
    if (kinds ? expectedHere.length === 0 : c.clean) {
      cleanCases++;
      if (foundHere.length > 0) falseAlarms++;
    }
    // One call without a price makes the price of the whole case unknown.
    prices.push(
      result.calls.some((call) => call.costMicroUsd === null)
        ? null
        : sum(result.calls.map((call) => call.costMicroUsd ?? 0)),
    );
  }
  const perKind = [...counts]
    .map(([kind, c]) => ({
      kind,
      ...c,
      recall: rate(c.expectedFound, c.expected),
      precision: rate(c.foundRight, c.found),
    }))
    .sort((a, b) => a.kind.localeCompare(b.kind, "ru"));
  const calls = [...results.values()].flatMap((r) => r.calls);
  const materials = cases.length;
  return {
    name: run.name,
    perKind,
    recall: rate(sum(perKind.map((k) => k.expectedFound)), sum(perKind.map((k) => k.expected))),
    precision: rate(sum(perKind.map((k) => k.foundRight)), sum(perKind.map((k) => k.found))),
    quality: perKind.length === 0 ? 0 : sum(perKind.map(f1)) / perKind.length,
    falseAlarmRate: rate(falseAlarms, cleanCases),
    priceMicroUsdPerMaterial: prices.includes(null) ? null : sum(prices as number[]) / materials,
    msPerMaterial: sum(calls.map((call) => call.ms)) / materials,
    tokensPerMaterial: sum(calls.map((call) => call.inputTokens + call.outputTokens)) / materials,
  };
}

/** A price for people: dollars, or «price unknown» — never 0 for a price nobody knows. */
export function formatPrice(microUsd: number | null): string {
  return microUsd === null ? PRICE_UNKNOWN : `$${(microUsd / 1_000_000).toFixed(4)}`;
}

/**
 * The variants that no other variant beats on both quality (higher) and price (lower). A variant with
 * an unknown price cannot be compared, so it stays off the frontier. Cheapest first.
 */
export function paretoFrontier(all: VariantMetrics[]): VariantMetrics[] {
  const priced = all.filter((m) => m.priceMicroUsdPerMaterial !== null);
  const price = (m: VariantMetrics) => m.priceMicroUsdPerMaterial!;
  return priced
    .filter(
      (m) =>
        !priced.some(
          (other) =>
            other.quality >= m.quality &&
            price(other) <= price(m) &&
            (other.quality > m.quality || price(other) < price(m)),
        ),
    )
    .sort((a, b) => price(a) - price(b) || b.quality - a.quality);
}

/**
 * The variant with the best quality among those that beat the baseline's quality and keep price and
 * time per Material within `times` of the baseline's. A tie goes to the cheaper variant. Without such
 * a variant the answer is to keep today's Methodologist.
 */
function recommend(
  baseline: VariantMetrics,
  variants: VariantMetrics[],
  limit: Recommendation["limit"],
  times: number,
): Recommendation {
  const basePrice = baseline.priceMicroUsdPerMaterial;
  if (basePrice === null) throw new Error("the baseline price is unknown: no limit can be set");
  const [best] = variants
    .filter(
      (m) =>
        m.priceMicroUsdPerMaterial !== null &&
        m.priceMicroUsdPerMaterial <= basePrice * times &&
        m.msPerMaterial <= baseline.msPerMaterial * times &&
        m.quality > baseline.quality,
    )
    .sort(
      (a, b) => b.quality - a.quality || a.priceMicroUsdPerMaterial! - b.priceMicroUsdPerMaterial!,
    );
  return { limit, times, answer: best?.name ?? KEEP_TODAYS };
}

export function analyze(cases: Case[], baseline: VariantRun, variants: VariantRun[]): Analysis {
  const names = [baseline, ...variants].map((run) => run.name);
  if (new Set(names).size !== names.length) throw new Error("two runs share a name");
  const base = computeMetrics(cases, baseline);
  const others = variants.map((run) => computeMetrics(cases, run));
  return {
    baseline: base,
    variants: others,
    frontier: paretoFrontier([base, ...others]).map((m) => m.name),
    recommendations: LIMITS.map(({ limit, times }) => recommend(base, others, limit, times)),
  };
}
