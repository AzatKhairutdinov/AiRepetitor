// A letter, a mark or a digit ends here or starts here. Built once: an expression with these classes
// takes milliseconds to compile, too long for each new word.
const WORD_BEFORE = /(?<=[\p{L}\p{M}\p{N}])/uy;
const WORD_AFTER = /[\p{L}\p{M}\p{N}]/uy;

const at = (edge: RegExp, text: string, index: number) => {
  edge.lastIndex = index;
  return edge.test(text);
};

/** Where `word` stands in `text` as a whole word, or null. */
export function wholeWord(text: string, word: string): RegExpExecArray | null {
  const escaped = word.normalize("NFC").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const search = new RegExp(escaped, "giu");
  const said = text.normalize("NFC");
  for (let found = search.exec(said); found; found = search.exec(said)) {
    const end = found.index + found[0].length;
    if (!at(WORD_BEFORE, said, found.index) && !at(WORD_AFTER, said, end)) return found;
    // The next place may start inside this one.
    search.lastIndex = found.index + (said.codePointAt(found.index)! > 0xffff ? 2 : 1);
  }
  return null;
}
