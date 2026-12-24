// What «word for word» means for the main phrases of a lesson: the API keeps the phrases that the
// lesson page can find, so both use this one rule. The point of an example is found here too.

const LETTER = /[\p{L}\p{N}]/u;

/** True when one word runs across the position `at`. */
const cutsWord = (text: string, at: number) =>
  LETTER.test(text[at - 1] ?? "") && LETTER.test(text[at] ?? "");

/** Where the phrase stands in the text word for word, never as a part of a word. */
export function phraseStarts(text: string, phrase: string): number[] {
  const starts: number[] = [];
  if (!phrase) return starts;
  for (let at = text.indexOf(phrase); at >= 0; at = text.indexOf(phrase, at + 1))
    if (!cutsWord(text, at) && !cutsWord(text, at + phrase.length)) starts.push(at);
  return starts;
}

/** A part of a text: marked or not. */
export interface Piece {
  text: string;
  marked: boolean;
}

/** The text cut at the places that `starts` gives for each of the phrases. */
export function cutAt(
  text: string,
  phrases: readonly string[],
  starts: (text: string, phrase: string) => readonly number[],
): Piece[] {
  const marked = Array.from({ length: text.length }, () => false);
  for (const phrase of phrases)
    for (const at of starts(text, phrase)) marked.fill(true, at, at + phrase.length);

  const pieces: Piece[] = [];
  for (let from = 0, to = 1; to <= text.length; to++)
    if (to === text.length || marked[to] !== marked[from]) {
      pieces.push({ text: text.slice(from, to), marked: marked[from]! });
      from = to;
    }
  return pieces;
}

/**
 * Where the marker of an example stands for one marked part. A part that is a word is marked at each
 * place where it is a word. Another part is an ending or stands in Chinese or Japanese text: it is
 * marked only when it stands there once, as nothing says which of several places it means.
 */
export function pointStarts(text: string, part: string): number[] {
  const words = phraseStarts(text, part);
  if (words.length) return words;
  const at = part ? text.indexOf(part) : -1;
  return at >= 0 && at === text.lastIndexOf(part) ? [at] : [];
}

/** An example cut at its point. */
export function pointPieces(text: string, parts: readonly string[]): Piece[] {
  return cutAt(text, parts, pointStarts);
}
