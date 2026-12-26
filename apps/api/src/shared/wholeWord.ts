/** Where `word` stands in `text` as a whole word, or null. */
export function wholeWord(text: string, word: string): RegExpExecArray | null {
  const escaped = word.normalize("NFC").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${escaped}(?![\\p{L}\\p{M}\\p{N}])`, "iu").exec(
    text.normalize("NFC"),
  );
}
