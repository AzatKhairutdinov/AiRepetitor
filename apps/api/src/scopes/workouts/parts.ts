// «Измени предложение»: the Learner may write only the part of the sentence that changes. Code
// finds the words that had to change and decides most such answers; the model judges the rest
// (judge.ts). Words are compared as whole answers are. No database and no model here.
import { plain, tokens } from "./tasks.ts";

const compared = (words: readonly string[], language: string) =>
  words.map((w) => plain(w, language));

/** An accepted sentence beside the sentence of the task. */
function compare(sentence: string, accepted: string, language: string) {
  /** The words of the accepted sentence, as it writes them. */
  const words = tokens(accepted);
  const from = compared(tokens(sentence), language);
  const to = compared(words, language);
  // The length of the longest common word sequence of what stands from these two places on.
  const rest = Array.from({ length: from.length + 1 }, () =>
    Array.from({ length: to.length + 1 }, () => 0),
  );
  for (let i = from.length - 1; i >= 0; i--)
    for (let j = to.length - 1; j >= 0; j--)
      rest[i]![j] =
        from[i] === to[j] ? rest[i + 1]![j + 1]! + 1 : Math.max(rest[i + 1]![j]!, rest[i]![j + 1]!);
  /** The places of the words that are not in that sequence: they had to change. */
  const changed = new Set(to.keys());
  /** Somewhere fewer words stand than the task sentence had there: a word is only removed. */
  let removes = false;
  let [i, j] = [0, 0];
  // The places after the last common word.
  let [afterI, afterJ] = [0, 0];
  while (i < from.length && j < to.length) {
    if (from[i] === to[j]) {
      removes ||= i - afterI > j - afterJ;
      changed.delete(j);
      [afterI, afterJ] = [++i, ++j];
    } else if (rest[i + 1]![j]! >= rest[i]![j + 1]!) i++;
    else j++;
  }
  removes ||= from.length - afterI > to.length - afterJ;
  return { words, same: compared(words, language), changed, removes };
}

/** The places of each run of `full` that is `part`: its words one after another. */
const runs = (full: readonly string[], part: readonly string[]) =>
  full.flatMap((_, start) =>
    part.every((word, k) => full[start + k] === word) ? [part.map((_, k) => start + k)] : [],
  );

/**
 * The places where the words of `part` stand in `full` in their order, with words left out between
 * them or not: the one choice that covers the most `changed` words, or none.
 */
function inOrder(
  full: readonly string[],
  part: readonly string[],
  changed: ReadonlySet<number>,
): number[][] {
  const count = (places: readonly number[]) => places.filter((j) => changed.has(j)).length;
  // best[k]: the places of the first k words of the part.
  const best: (number[] | undefined)[] = [[]];
  full.forEach((word, j) => {
    // From the end, so that one word of `full` stands for one word of the part only.
    for (let k = part.length; k > 0; k--) {
      const before = best[k - 1];
      if (part[k - 1] !== word || !before) continue;
      const places = [...before, j];
      if (!best[k] || count(places) > count(best[k]!)) best[k] = places;
    }
  });
  const found = best[part.length];
  return found ? [found] : [];
}

/**
 * The accepted sentences that are longer than the answer and hold its words where `find` looks, the
 * one with the fewest missing changed words first.
 */
function holding(
  sentence: string,
  accept: readonly string[],
  text: string,
  language: string,
  find: typeof inOrder,
) {
  const part = compared(tokens(text), language);
  if (part.length === 0) return [];
  return accept
    .flatMap((full) => {
      const { words, same, changed, removes } = compare(sentence, full, language);
      if (part.length >= words.length) return [];
      return find(same, part, changed).map((places) => ({
        full,
        words,
        changed,
        removes,
        missing: [...changed].filter((j) => !places.includes(j)),
      }));
    })
    .sort((a, b) => a.missing.length - b.missing.length);
}

/**
 * What code says about an answer that is not a whole accepted sentence: right or wrong for an
 * unbroken part of one, and nothing when the model has to judge it.
 */
export function judgePart(
  sentence: string,
  accept: readonly string[],
  text: string,
  language: string,
): boolean | undefined {
  // Code reads only a sentence that has a changed word and has no word that was only removed.
  const best = holding(sentence, accept, text, language, runs).find(
    (h) => h.changed.size > 0 && !h.removes,
  );
  if (!best) return undefined;
  if (best.missing.length === 0) return true;
  // A speaker can often leave out the first word of a sentence, such as a pronoun.
  return best.missing.length === 1 && best.missing[0] === 0 ? undefined : false;
}

/**
 * The accepted sentence that the answer is a part of, its words there in their order, and the words
 * that had to change and are not in the answer.
 */
export function partOf(
  sentence: string,
  accept: readonly string[],
  text: string,
  language: string,
): { full: string; missing: string[] } | undefined {
  const best = holding(sentence, accept, text, language, inOrder)[0];
  return best && { full: best.full, missing: best.missing.map((j) => best.words[j]!) };
}

/** The words of an accepted sentence that had to change, as it writes them. */
export function changedWords(sentence: string, accepted: string, language: string): string[] {
  const { words, changed } = compare(sentence, accepted, language);
  return words.filter((_, j) => changed.has(j));
}
