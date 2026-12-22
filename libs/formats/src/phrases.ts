// What «word for word» means for the main phrases of a lesson: the API keeps the phrases that the
// lesson page can find, so both use this one rule.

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
