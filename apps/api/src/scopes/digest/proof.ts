// The proof of a Methodologist finding: its quotes must be found in the text they are about. The
// check is code, it calls no model. A finding whose proof is missing is dropped, with its reason.
import type { ReviewError } from "@airepetitor/flows";

/**
 * Share of a quote's words that must be found, in order, in one place of the text. Tuned offline on
 * the reference cases of the Methodologist eval (ADR 0021): 0.9 is the lowest value of 0.6 to 1.0
 * that keeps no quote of another case. At 0.85 a quote of 8 words with the words of another text
 * in 7 places is kept. At 0.9 one changed word is accepted in a quote of 10 words or more.
 */
export const PROOF_THRESHOLD = 0.9;

/** A quote of fewer words must match exactly: one damaged word would change too much of it. */
const MIN_FUZZY_WORDS = 4;

/** Places of the text tried by the fuzzy match, the ones with the most words of the quote first. */
const MAX_WINDOWS = 5;

type DropReason = "text quote not found" | "source quote not found" | "no quote given";

/** A finding that did not stay, with the reason the Check Report shows. */
export type DroppedError = ReviewError & { reason: DropReason };

/** The words of a text, as they are compared: no case, no marks, accents and «ё» kept. */
function proofWords(text: string): string[] {
  return text
    .normalize("NFC")
    .toLowerCase()
    .replace(/[\p{Pi}\p{Pf}'`´ʼ"]/gu, "")
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, " ")
    .split(" ")
    .filter(Boolean);
}

/** A text as a word list with the places of each word, made once for all quotes. */
export interface ProofText {
  words: readonly string[];
  places: ReadonlyMap<string, readonly number[]>;
}

export function proofText(text: string): ProofText {
  const words = proofWords(text);
  const places = new Map<string, number[]>();
  words.forEach((w, i) => {
    const list = places.get(w);
    if (list) list.push(i);
    else places.set(w, [i]);
  });
  return { words, places };
}

/** The quote's words are in the text one after the other. The rarest word of the quote leads. */
function foundExactly(text: ProofText, quote: readonly string[]): boolean {
  let anchor = 0;
  let anchorPlaces: readonly number[] | undefined;
  for (let i = 0; i < quote.length; i++) {
    const places = text.places.get(quote[i] as string);
    if (!places) return false;
    if (!anchorPlaces || places.length < anchorPlaces.length) {
      anchor = i;
      anchorPlaces = places;
    }
  }
  return (anchorPlaces ?? []).some((p) => {
    const start = p - anchor;
    return (
      start >= 0 &&
      start + quote.length <= text.words.length &&
      quote.every((w, i) => text.words[start + i] === w)
    );
  });
}

/** Chinese and Japanese put no spaces between words. */
const WRITTEN_WITHOUT_SPACES = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

/**
 * Whether one of `phrases` is in one of `texts`, word for word, whatever the case of the letters
 * and the marks. A phrase in Chinese or Japanese characters may also be a part of a longer run of
 * characters. A phrase with no letter, such as a sum, does not count.
 */
export function anyPhraseFound(texts: readonly string[], phrases: readonly string[]): boolean {
  const read = texts.map(proofText);
  const runs = read.map((text) => text.words.join(" "));
  return phrases
    .filter((phrase) => /\p{L}/u.test(phrase))
    .some((phrase) => {
      const words = proofWords(phrase);
      return WRITTEN_WITHOUT_SPACES.test(phrase)
        ? runs.some((run) => run.includes(words.join(" ")))
        : read.some((text) => foundExactly(text, words));
    });
}

/** Length of the longest common subsequence of two word lists. */
function commonLength(quote: readonly string[], from: number, to: number, text: readonly string[]) {
  let row = Array.from({ length: to - from + 1 }, () => 0);
  for (const word of quote) {
    const next = Array.from({ length: row.length }, () => 0);
    for (let j = 1; j < row.length; j++)
      next[j] =
        text[from + j - 1] === word
          ? (row[j - 1] as number) + 1
          : Math.max(row[j] as number, next[j - 1] as number);
    row = next;
  }
  return row[row.length - 1] as number;
}

/**
 * The quote's words are in the text in order, with a few words damaged, added or lost. Only the
 * places that hold enough words of the quote are compared, not the whole text.
 */
function foundNearly(text: ProofText, quote: readonly string[], threshold: number): boolean {
  const need = Math.ceil(threshold * quote.length - 1e-9);
  const span = quote.length + Math.max(2, Math.ceil(quote.length / 2));
  const hits = [...new Set(quote)].flatMap((w) => text.places.get(w) ?? []).sort((a, b) => a - b);
  // Words of the quote inside [hits[i], hits[i] + span): fewer than `need` cannot match.
  const windows: { start: number; count: number }[] = [];
  let end = 0;
  for (let i = 0; i < hits.length; i++) {
    const start = hits[i] as number;
    while (end < hits.length && (hits[end] as number) < start + span) end++;
    if (end - i >= need) windows.push({ start, count: end - i });
  }
  windows.sort((a, b) => b.count - a.count || a.start - b.start);
  const tried: number[] = [];
  for (const { start } of windows) {
    if (tried.length === MAX_WINDOWS) break;
    if (tried.some((t) => Math.abs(t - start) < span / 2)) continue;
    tried.push(start);
    const to = Math.min(text.words.length, start + span);
    if (commonLength(quote, start, to, text.words) >= need) return true;
  }
  return false;
}

/** Whether `quote` is in `text`: exactly, or for a quote of 4 words or more nearly. */
export function quoteFound(text: ProofText, quote: string, threshold = PROOF_THRESHOLD): boolean {
  const words = proofWords(quote);
  if (!words.length) return false;
  if (foundExactly(text, words)) return true;
  return words.length >= MIN_FUZZY_WORDS && foundNearly(text, words, threshold);
}

/** What the quotes of a review are searched in. */
export interface ProofSubject {
  /** The text the findings are about: the Digest, or the edit. */
  text: string;
  /** The texts of the source, each searched alone: a quote must not join two of them. */
  sources: readonly string[];
}

const NEEDS_SOURCE_QUOTE: ReadonlySet<ReviewError["kind"]> = new Set(["факт", "пропуск"]);
const NEEDS_TEXT_QUOTE: ReadonlySet<ReviewError["kind"]> = new Set([
  "факт",
  "пропуск",
  "добавлено",
  "шаблон",
  "простой русский",
]);

/**
 * Keeps the findings whose proof is in the texts. «факт» and «пропуск» need a quote of the text and
 * one of a source, «добавлено» a quote of the text and the mark `absent`, «шаблон» and «простой
 * русский» a quote of the text. The other kinds stay as they are.
 */
export function proveFindings(
  errors: readonly ReviewError[],
  subject: ProofSubject,
): { kept: ReviewError[]; dropped: DroppedError[] } {
  const text = proofText(subject.text);
  const sources = subject.sources.map(proofText);
  const kept: ReviewError[] = [];
  const dropped: DroppedError[] = [];
  for (const e of errors) {
    const reason = dropReason(e, text, sources);
    if (reason) dropped.push({ ...e, reason });
    else kept.push(e);
  }
  return { kept, dropped };
}

function dropReason(
  e: ReviewError,
  text: ProofText,
  sources: readonly ProofText[],
): DropReason | null {
  if (!NEEDS_TEXT_QUOTE.has(e.kind)) return null;
  const needsSource = NEEDS_SOURCE_QUOTE.has(e.kind);
  const missingMark = e.kind === "добавлено" && e.absent !== true;
  if (!proofWords(e.quote).length) return "no quote given";
  if (needsSource && !proofWords(e.sourceQuote ?? "").length) return "no quote given";
  if (missingMark) return "no quote given";
  if (!quoteFound(text, e.quote)) return "text quote not found";
  if (needsSource && !sources.some((s) => quoteFound(s, e.sourceQuote ?? "")))
    return "source quote not found";
  return null;
}
