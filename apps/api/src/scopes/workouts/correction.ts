// A right reply or translation can have a slip. The model writes the sentence in its right form
// (judge.ts); code checks it and marks the words that it changed. A form that differs from the
// answer only in what is no slip is none, and neither is one that rewrites the answer. The own text
// of «Домашка» is compared in the same way, but whatever changed in it, capitals and punctuation
// too: each changed place has a number, what the Learner wrote and why. No database and no model
// here.
import { cyrillicToLatin, latinToCyrillic } from "@airepetitor/formats/serbian";
import type {
  AnswerVerdict,
  CodeChecks,
  LetterPart,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { plainRussianViolations } from "../../shared/structured.ts";
import { saysPhrase } from "./spoken.ts";
import { plain } from "./tasks.ts";

/** A longer reason is not a short one. */
const REASON_LENGTH = 120;

/** A word, without the punctuation around it. An elided word, as «l’», is a word of its own. */
const WORD =
  /[\p{L}\p{M}\p{N}]+(?:(?:-|(?<=\p{N})[.,:](?=\p{N}))[\p{L}\p{M}\p{N}]+)*(?:['’](?=\p{L}))?/gu;
/** Chinese and Japanese put no space between words: each character counts as one. */
const CHARACTER = /[\p{L}\p{N}]\p{M}*/gu;
const BY_CHARACTER = new Set(["zh", "ja"]);

/** The answer of the Learner; `spoken` when the text is what the app heard. */
export interface Said {
  text: string;
  spoken: boolean;
}

/**
 * The text as it is compared. The Learner did not write the accents of a said answer, so those on
 * Latin letters do not count there. Serbian is read in Cyrillic first: «č» is a letter of its own.
 */
function compared(text: string, { spoken }: Said, language: string): string {
  if (!spoken) return text;
  return (language === "sr" ? latinToCyrillic(text) : text)
    .normalize("NFD")
    .replace(/(\p{Script=Latin})\p{M}+/gu, "$1")
    .normalize("NFC");
}

/** The words of a text, each with its place in it and the form that is compared. */
function wordsOf(text: string, said: Said, language: string) {
  const pattern = BY_CHARACTER.has(language) ? CHARACTER : WORD;
  return [...text.matchAll(pattern)].map(({ 0: word, index }) => ({
    start: index,
    end: index + word.length,
    key: plain(compared(word, said, language), language),
  }));
}

/** Whether the text says what the answer says: capitals and punctuation do not count. */
function says(text: string, said: Said, language: string): boolean {
  const keys = (t: string) =>
    wordsOf(t, said, language)
      .map((w) => w.key)
      .join(" ");
  const bare = (t: string) => compared(t, said, language);
  return (
    // Both: an accent can be all that makes a word a number.
    saysPhrase(text, said.text, language) ||
    saysPhrase(bare(text), bare(said.text), language) ||
    keys(text) === keys(said.text)
  );
}

/** How many letters must change to make one word of the other. */
function distance(a: readonly string[], b: readonly string[]): number {
  let above = Array.from({ length: b.length + 1 }, (_, j) => j);
  a.forEach((letter, i) => {
    const row = [i + 1];
    b.forEach((other, j) => {
      row.push(Math.min(row[j]! + 1, above[j + 1]! + 1, above[j]! + (letter === other ? 0 : 1)));
    });
    above = row;
  });
  return above[b.length]!;
}

/** Whether a word of the Learner is still the same word after the change. */
function kept(own: string, right: string, language: string): boolean {
  if (own === right) return true;
  if (BY_CHARACTER.has(language)) return false;
  const letters = [...own];
  return distance(letters, [...right]) <= (letters.length <= 4 ? 1 : 2);
}

/**
 * The pairs of places of the words that are kept, in their order in both texts: as many as can be,
 * and of those the most that did not change at all.
 */
function pairs(own: readonly string[], right: readonly string[], language: string) {
  // More than all the unchanged words can add, so that one more kept word always wins.
  const one = own.length + 1;
  const width = right.length + 1;
  // best[i * width + j]: the score of the words of `own` from `i` and those of `right` from `j`.
  const best = new Int32Array((own.length + 1) * width);
  const at = (i: number, j: number) => best[i * width + j]!;
  const score = (i: number, j: number) =>
    kept(own[i]!, right[j]!, language)
      ? at(i + 1, j + 1) + one + (own[i] === right[j] ? 1 : 0)
      : -1;
  for (let i = own.length - 1; i >= 0; i--)
    for (let j = right.length - 1; j >= 0; j--)
      best[i * width + j] = Math.max(at(i + 1, j), at(i, j + 1), score(i, j));
  const found: [number, number][] = [];
  let [i, j] = [0, 0];
  while (i < own.length && j < right.length) {
    if (at(i, j) === score(i, j)) found.push([i++, j++]);
    else if (at(i, j) === at(i + 1, j)) i++;
    else j++;
  }
  return found;
}

type Words = ReturnType<typeof wordsOf>;

/** Marks as they are compared: a model can write another form of a mark than the Learner typed. */
const oneForm = (text: string) =>
  text
    .normalize("NFKC")
    .replace(/\s+/g, "")
    .replace(/[‘’]/g, "'")
    .replace(/[“”„«»]/g, '"')
    .replace(/[–—−]/g, "-");

/**
 * Each word as it is written, with its capitals and its marks, from `from` up to `to` of the text.
 * The marks right before a word are its own; those before a space stay with the word before.
 */
function writtenOf(text: string, words: Words) {
  const starts = words.map((word, n) => {
    const gap = text.slice(words[n - 1]?.end ?? 0, word.start);
    const before = n === 0 ? gap.trimStart() : (/\s(\S*)$/.exec(gap)?.[1] ?? "");
    return word.start - before.length;
  });
  return words.map((word, n) => {
    const from = starts[n]!;
    const to = word.end + text.slice(word.end, starts[n + 1]).trimEnd().length;
    return {
      from,
      to,
      form: oneForm(text.slice(from, to)),
      lead: oneForm(text.slice(from, word.start)),
      trail: oneForm(text.slice(word.end, to)),
    };
  });
}

/**
 * The places of the words of the right form that were changed or added, or that stand next to words
 * that were only removed; how many words were kept and how many were added.
 */
function changes(own: readonly string[], words: Words, language: string) {
  const same = pairs(
    own,
    words.map((w) => w.key),
    language,
  );
  const marked = new Set(same.filter(([i, j]) => own[i] !== words[j]!.key).map(([, j]) => j));
  let added = 0;
  // The gaps between the kept words, the ends of both texts included.
  [[-1, -1] as const, ...same].forEach(([i, j], k) => {
    const [nextI, nextJ] = same[k] ?? [own.length, words.length];
    const [gone, come] = [nextI - i - 1, nextJ - j - 1];
    added += Math.max(0, come - gone);
    for (let n = j + 1; n < nextJ; n++) marked.add(n);
    if (gone > 0 && come === 0) marked.add(nextJ < words.length ? nextJ : j);
  });
  return { marked, added, kept: same.length };
}

/** The text in parts, with the words at the marked places as changed ones. */
function inParts(text: string, words: Words, marked: ReadonlySet<number>) {
  const parts: NonNullable<AnswerVerdict["correction"]> = [];
  let end = 0;
  words.forEach((word, j) => {
    if (!marked.has(j)) return;
    if (word.start > end) parts.push({ text: text.slice(end, word.start), changed: false });
    parts.push({ text: text.slice(word.start, word.end), changed: true });
    end = word.end;
  });
  if (end < text.length) parts.push({ text: text.slice(end), changed: false });
  return parts;
}

/** Serbian is shown in the script that the Learner chose, and the screen starts from Latin. */
const inLatin = (text: string, language: string) =>
  (language === "sr" ? cyrillicToLatin(text) : text).normalize("NFC");

/**
 * The right form in parts, with the changed and added words marked; a word next to words that were
 * only removed is marked too. Nothing when no word changed, or when the form keeps fewer than two
 * thirds of the words of the Learner or adds many: then it is another sentence.
 */
function correction(
  corrected: string,
  said: Said,
  language: string,
): AnswerVerdict["correction"] | undefined {
  const right = inLatin(corrected, language).replace(/\s+/g, " ").trim();
  if (says(right, said, language)) return undefined;
  const own = wordsOf(said.text.normalize("NFC"), said, language).map((w) => w.key);
  const words = wordsOf(right, said, language);
  /** More than two words and more than a third of the answer. */
  const many = (added: number) => added > Math.max(2, own.length / 3);
  if (own.length === 0 || many(words.length - own.length)) return undefined;
  const { marked, added, kept } = changes(own, words, language);
  if (kept * 3 < own.length * 2) return undefined;
  if (many(added) || marked.size === 0) return undefined;
  return inParts(right, words, marked);
}

/** The reason when it is one short line of plain Russian. */
function plainReason(reason: string, checks: CodeChecks): string | undefined {
  const text = reason.trim();
  return !text.includes("\n") &&
    text.length <= REASON_LENGTH &&
    /\p{Script=Cyrillic}/u.test(text) &&
    plainRussianViolations([{ text, target: false }], checks).length === 0
    ? text
    : undefined;
}

/** More pairs of words than this take too long to compare in a request. */
const MOST_PAIRS = 90_000;

/** A fix of an own text as the Tutor wrote it: the words of the Learner, the right ones and why. */
export interface SaidFix {
  was: string;
  now: string;
  reason: string;
}

/** Words of one text, from the place `from` up to `to`. */
type Range = [from: number, to: number];

/** Where the two texts differ. */
interface Place {
  own: Range;
  right: Range;
}

/** Whether the word `i` of the Learner is written as the word `j` of the right form. */
type Same = (i: number, j: number) => boolean;

/**
 * The places where the right form differs from the text of the Learner, in their order. Two changed
 * words side by side are two places. A word that was only added or removed takes the word beside it,
 * so a place has words in both texts.
 */
function places(
  own: readonly string[],
  right: readonly string[],
  language: string,
  same: Same,
): Place[] {
  const found: Place[] = [];
  if (own.length === 0 || right.length === 0) return found;
  let open: Place | undefined;
  // Whether the open place holds a word that was kept and changed.
  let paired = false;
  const close = (wordAfter: boolean) => {
    if (!open) return;
    let [a, b] = open.own;
    let [c, d] = open.right;
    if (a === b || c === d) {
      // The word after the place is the same in both texts; at their end, the one before it is.
      if (wordAfter) [b, d] = [b + 1, d + 1];
      else [a, c] = [a - 1, c - 1];
    }
    // The word before the last place can be the one that the place before it took.
    const last = found.at(-1);
    if (last && c < last.right[1]) [last.own[1], last.right[1]] = [b, d];
    else found.push({ own: [a, b], right: [c, d] });
    open = undefined;
    paired = false;
  };
  /** The open place, or a new one from `i` and `j`, up to the words before `toI` and `toJ`. */
  const grow = (i: number, j: number, toI: number, toJ: number): Place => ({
    own: [open?.own[0] ?? i, toI],
    right: [open?.right[0] ?? j, toJ],
  });
  const end = [own.length, right.length] as const;
  let [i, j] = [0, 0];
  for (const [nextI, nextJ] of [...pairs(own, right, language), end]) {
    if (nextI > i || nextJ > j) open = grow(i, j, nextI, nextJ);
    if (nextI === own.length && nextJ === right.length) close(false);
    else if (same(nextI, nextJ)) close(true);
    else {
      if (paired) close(true);
      open = grow(nextI, nextJ, nextI + 1, nextJ + 1);
      paired = true;
    }
    [i, j] = [nextI + 1, nextJ + 1];
  }
  return found;
}

/** Whether the words of `quote` stand in `keys` from the place `at`. */
const standsAt = (quote: readonly string[], keys: readonly string[], at: number) =>
  quote.every((key, n) => keys[at + n] === key);

/** Whether the words of `quote` stand in `keys` with at least one word of the range. */
const quoted = (quote: readonly string[], keys: readonly string[], [from, to]: Range) =>
  quote.length > 0 &&
  keys.some((_, at) => at < to && at + quote.length > from && standsAt(quote, keys, at));

/**
 * Whether the words of `quote` stand in `keys` around all the words of the range. A range with no
 * word, where a word was added or removed, needs them around its place or right beside it.
 */
const holds = (quote: readonly string[], keys: readonly string[], [from, to]: Range) =>
  quote.length > 0 &&
  keys.some((_, at) => at <= from && at + quote.length >= to && standsAt(quote, keys, at));

/** The place without the words at its ends that stayed as written; each text keeps `least` words. */
function trimmed({ own: [a, b], right: [c, d] }: Place, same: Same, least: number): Place {
  while (b - a > least && d - c > least && same(b - 1, d - 1)) [b, d] = [b - 1, d - 1];
  while (b - a > least && d - c > least && same(a, c)) [a, c] = [a + 1, c + 1];
  return { own: [a, b], right: [c, d] };
}

/** From the start of the first range to the end of the second; an empty range adds nothing. */
const over = (first: Range, second: Range): Range => {
  if (first[0] === first[1]) return second;
  return second[0] === second[1] ? first : [first[0], second[1]];
};

/** A fix with its words as they are compared. */
interface Quote {
  was: string[];
  now: string[];
  reason: string;
}

/**
 * The places with their fixes. Changed places one after the other that one fix covers are one place,
 * so a moved word is one. A place takes the shortest fix that quotes all that changed in it, else
 * the one that quotes it best.
 */
function withFixes(
  found: readonly Place[],
  said: readonly Quote[],
  own: readonly string[],
  right: readonly string[],
  same: Same,
) {
  const covers = (f: Quote, at: Place) =>
    holds(f.was, own, at.own) && holds(f.now, right, at.right);
  const groups: { place: Place; changed: Place; cover: Quote | undefined; joined: boolean }[] = [];
  for (const place of found) {
    const changed = trimmed(place, same, 0);
    const cover = said
      .filter((f) => covers(f, changed))
      .sort((a, b) => a.now.length - b.now.length)[0];
    const last = groups.at(-1);
    if (cover && last?.cover === cover) {
      const both = {
        own: over(last.changed.own, changed.own),
        right: over(last.changed.right, changed.right),
      };
      // A short fix can quote two places that are far apart, each in its turn.
      if (covers(cover, both)) {
        last.place = {
          own: [last.place.own[0], place.own[1]],
          right: [last.place.right[0], place.right[1]],
        };
        last.changed = both;
        last.joined = true;
        continue;
      }
    }
    groups.push({ place, changed, cover, joined: false });
  }
  return groups.map(({ place, cover, joined }) => {
    // The fix that quotes the place in both texts wins over one that quotes it in one.
    const score = (f: Quote) =>
      Number(quoted(f.was, own, place.own)) + Number(quoted(f.now, right, place.right));
    return {
      // Joined places can end in a word that was taken only as a neighbour.
      place: joined ? trimmed(place, same, 1) : place,
      fix: cover ?? said.filter(score).sort((a, b) => score(b) - score(a))[0],
    };
  });
}

/**
 * The right form of a text of the Learner's own, with its lines, in parts. Each changed place is one
 * part with its number, the words of the Learner there and the reason of the fix that quotes them.
 * No change is lost: the places come from the two texts, not from `fixes`. A far longer text than
 * «Домашка» asks for takes no marks, and `unmarked` says so.
 */
export function markedText(
  corrected: string,
  text: string,
  language: string,
  fixes: readonly SaidFix[] = [],
  checks?: CodeChecks,
): { parts: LetterPart[]; unmarked?: boolean } {
  const right = inLatin(corrected, language)
    .replace(/[^\S\n]+/g, " ")
    .trim();
  // Both texts in one script, so a Serbian text in Cyrillic has its own changes only.
  const written = { text: inLatin(text, language), spoken: false };
  const keysOf = (words: Words) => words.map((w) => w.key);
  const quote = (of: string) => keysOf(wordsOf(inLatin(of, language), written, language));
  const before = wordsOf(written.text, written, language);
  const words = wordsOf(right, written, language);
  if (before.length * words.length > MOST_PAIRS)
    return { parts: [{ text: right, changed: false }], unmarked: true };
  const own = keysOf(before);
  const keys = keysOf(words);
  const said = fixes.map((f) => ({ ...f, was: quote(f.was), now: quote(f.now) }));
  const ownWritten = writtenOf(written.text, before);
  const rightWritten = writtenOf(right, words);
  const same: Same = (i, j) => ownWritten[i]!.form === rightWritten[j]!.form;
  const parts: LetterPart[] = [];
  let end = 0;
  const found = places(own, keys, language, same);
  withFixes(found, said, own, keys, same).forEach(({ place, fix }, n) => {
    const reason = fix && checks ? plainReason(fix.reason, checks) : undefined;
    const [a, b] = [place.own[0], place.own[1] - 1];
    const [c, d] = [place.right[0], place.right[1] - 1];
    // Marks at an end of the place are part of it only when they changed.
    const lead = ownWritten[a]!.lead !== rightWritten[c]!.lead;
    const trail = ownWritten[b]!.trail !== rightWritten[d]!.trail;
    const from = lead ? rightWritten[c]!.from : words[c]!.start;
    const to = trail ? rightWritten[d]!.to : words[d]!.end;
    const was = written.text.slice(
      lead ? ownWritten[a]!.from : before[a]!.start,
      trail ? ownWritten[b]!.to : before[b]!.end,
    );
    if (from > end) parts.push({ text: right.slice(end, from), changed: false });
    parts.push({
      text: right.slice(from, to),
      changed: true,
      number: n + 1,
      was: was.replace(/\s+/g, " "),
      ...(reason && { reason }),
    });
    end = to;
  });
  if (end < right.length) parts.push({ text: right.slice(end), changed: false });
  return { parts };
}

/**
 * What the verdict of a right answer adds to «Ответ подходит»: the right form of a sentence with a
 * slip, and its reason; else whether `model`, the sample or the phrase of the lesson, says what the
 * Learner said. `corrected` and `reason` are the model's; with no `checks` no reason is shown.
 */
export function reviewRight(
  said: Said,
  model: string,
  language: string,
  { corrected, reason, checks }: { corrected?: string; reason?: string; checks?: CodeChecks },
): Pick<AnswerVerdict, "correction" | "note" | "sameAsAnswer"> {
  const parts = corrected?.trim() ? correction(corrected, said, language) : undefined;
  if (!parts) return says(model, said, language) ? { sameAsAnswer: true } : {};
  const note = reason && checks ? plainReason(reason, checks) : undefined;
  return { correction: parts, ...(note && { note }) };
}
