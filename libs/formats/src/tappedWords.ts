// What a Learner can tap for a translation: a word of Latin letters. The web finds the words of a
// text and the API finds the same word at the same place, so both use this one rule.

/** Latin letters with their marks; an apostrophe or a hyphen joins two runs of letters. */
const WORD =
  /\p{Script=Latin}[\p{Script=Latin}\p{M}]*(?:['’-]\p{Script=Latin}[\p{Script=Latin}\p{M}]*)*/gu;

/**
 * The end of a sentence inside a line: its last end mark and the space after it. A pattern for the
 * whole run of marks would take quadratic time on a long run.
 */
const SENTENCE_END = /[.!?…]\s+/g;

/** The longest phrase that goes with a word as its context. */
export const MAX_PHRASE = 500;

/** The words of a line with the place where each starts. */
export function lineWords(line: string): { word: string; start: number }[] {
  return Array.from(line.matchAll(WORD), (match) => ({ word: match[0], start: match.index }));
}

/**
 * The context of the word number `position` of a line: the line itself or, when it is too long, the
 * sentence of the word, or the words around it. `position` is then the number of the word there.
 */
export function phraseAt(line: string, position: number): { phrase: string; position: number } {
  if (line.length <= MAX_PHRASE) return { phrase: line, position };
  const words = lineWords(line);
  const at = words[position]?.start ?? 0;
  let from = 0;
  let to = line.length;
  for (const match of line.matchAll(SENTENCE_END)) {
    const next = match.index + match[0].length;
    if (next <= at) from = next;
    else {
      to = match.index + match[0].trimEnd().length;
      break;
    }
  }
  if (to - from > MAX_PHRASE) {
    // Half of the room stands before the word, and the cut goes between words.
    from = words.find((w) => w.start >= Math.max(from, at - MAX_PHRASE / 2))?.start ?? at;
    const last = words.filter((w) => w.start + w.word.length <= from + MAX_PHRASE).at(-1);
    to = last ? last.start + last.word.length : from + MAX_PHRASE;
  }
  return {
    phrase: line.slice(from, to),
    position: position - words.filter((w) => w.start < from).length,
  };
}
