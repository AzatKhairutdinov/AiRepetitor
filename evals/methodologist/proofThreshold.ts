// The threshold of the quote check (`PROOF_THRESHOLD` of the digest scope), tuned offline. The expected
// quotes of the reference cases are damaged a little, and each quote is searched in the text of the
// other cases. No model is called. ADR 0021 holds the result and the reasons.
import { type MethodologistCase, loadCases } from "./case.ts";
import { type ProofText, proofText, quoteFound } from "../../apps/api/src/scopes/digest/index.ts";

/** The thresholds tried: 0.6 to 1.0 in steps of 0.05. */
export const PROOF_GRID: readonly number[] = Array.from({ length: 9 }, (_, i) => (12 + i) / 20);

/**
 * One changed word is light damage only in a quote of at least this many words, where it is at most
 * a tenth of the quote. In a shorter quote it is heavy damage: a quote of 8 words with one word
 * wrong looks like the sentence of another text that has the same words in 7 places.
 */
export const MIN_WORDS_FOR_CHANGED_WORD = 10;

/** A quote of fewer words must match exactly, so it has no damage to test (`MIN_FUZZY_WORDS`). */
const MIN_FUZZY_WORDS = 4;

const WORD = /[\p{L}\p{N}\p{M}]+/gu;

/** An expected quote of a reference case that the check may match nearly. */
export interface ProofQuote {
  caseId: string;
  kind: string;
  quote: string;
  words: number;
}

/** The expected quotes of 4 words or more. */
export function proofQuotes(cases: readonly MethodologistCase[]): ProofQuote[] {
  return cases.flatMap((c) =>
    c.expected
      .map((e) => ({
        caseId: c.id,
        kind: e.kind,
        quote: e.quote,
        words: (e.quote.match(WORD) ?? []).length,
      }))
      .filter((q) => q.words >= MIN_FUZZY_WORDS),
  );
}

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === "object") return Object.values(value).flatMap(strings);
  return [];
}

/**
 * The texts a quote of this kind is searched in, as the check does it: a quote of «пропуск» in each
 * Source text alone, any other quote in the text of the work.
 */
export function searchedTexts(c: MethodologistCase, kind: string): ProofText[] {
  if (kind === "пропуск") return c.type === "digest" ? c.sources.map((s) => proofText(s.text)) : [];
  return [proofText(strings(c.type === "digest" ? c.digest : c.edit).join("\n"))];
}

/** A light damage of a quote, with the name the report gives it. */
export interface Damage {
  name: string;
  text: string;
}

/** Other case, other spaces, other quote marks, all three, and one changed word. */
export function lightDamage(q: ProofQuote): Damage[] {
  const spaces = (text: string) => text.replace(/ /g, "  \n ");
  const damage: Damage[] = [
    { name: "other case", text: q.quote.toUpperCase() },
    { name: "other spaces", text: spaces(q.quote) },
    { name: "other quote marks", text: `„${q.quote}“` },
    { name: "all three", text: `«${spaces(q.quote.toUpperCase())}»` },
  ];
  if (q.words >= MIN_WORDS_FOR_CHANGED_WORD)
    for (let at = 0; at < q.words; at++) {
      let i = 0;
      damage.push({
        name: `word ${at + 1} changed`,
        text: q.quote.replace(WORD, (w) => (i++ === at ? "zzqx" : w)),
      });
    }
  return damage;
}

/** What one threshold does with the damaged quotes and the wrong ones. */
export interface ThresholdResult {
  threshold: number;
  /** Damaged quotes tried, and the ones that were not accepted, as «case: damage». */
  damaged: number;
  lost: string[];
  /** Wrong quotes tried, and the number that were accepted. */
  wrong: number;
  kept: number;
}

/**
 * Tries each threshold. A damaged quote is searched where it comes from. A wrong quote is the quote
 * of one case searched in the text of another case that does not hold it whole: a case made of
 * another one (its text is the same) is no wrong text.
 */
export function sweepThresholds(
  cases: readonly MethodologistCase[] = loadCases(),
  grid: readonly number[] = PROOF_GRID,
): ThresholdResult[] {
  const quotes = proofQuotes(cases).map((q) => ({
    q,
    damage: lightDamage(q),
    own: searchedTexts(cases.find((c) => c.id === q.caseId) as MethodologistCase, q.kind),
    others: cases
      .filter((c) => c.id !== q.caseId)
      .map((c) => searchedTexts(c, q.kind))
      .filter((texts) => !texts.some((t) => quoteFound(t, q.quote, 1))),
  }));
  return grid.map((threshold) => {
    const result: ThresholdResult = { threshold, damaged: 0, lost: [], wrong: 0, kept: 0 };
    for (const { q, damage, own, others } of quotes) {
      for (const d of damage) {
        result.damaged++;
        if (!own.some((t) => quoteFound(t, d.text, threshold)))
          result.lost.push(`${q.caseId}: ${d.name}`);
      }
      for (const texts of others) {
        result.wrong++;
        if (texts.some((t) => quoteFound(t, q.quote, threshold))) result.kept++;
      }
    }
    return result;
  });
}

/** The lowest threshold that accepts no wrong quote; null when every threshold accepts one. */
export function chooseThreshold(results: readonly ThresholdResult[]): number | null {
  return results.find((r) => r.kept === 0)?.threshold ?? null;
}
