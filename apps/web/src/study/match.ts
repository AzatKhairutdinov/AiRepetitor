// Finds the words of «Слова» in a target-language text. A word matches its entry by the form
// without case and without stress marks; other diacritics (ñ, ü, č, š, ć, đ, ž) still count.

/** Combining marks that only show stress or tone: acute, grave, macron, double grave, inverted breve. */
const STRESS = /[̀́̄̏̑]/gu;

/** A word: letters with marks inside, apostrophes and hyphens between letters. */
const WORD = /(\p{L}[\p{L}\p{M}]*(?:['’-]\p{L}[\p{L}\p{M}]*)*)/u;

function normalizeWord(word: string): string {
  return word.normalize("NFD").replace(STRESS, "").normalize("NFC").toLocaleLowerCase();
}

/** Lookup of the entries by their normalized form; an entry may span several words. */
export interface WordIndex<T> {
  entries: Map<string, T>;
  /** Most words in one entry. */
  longest: number;
}

export function indexWords<T>(items: readonly T[], wordOf: (item: T) => string): WordIndex<T> {
  const entries = new Map<string, T>();
  let longest = 0;
  for (const item of items) {
    const words = wordOf(item)
      .split(WORD)
      .filter((_, i) => i % 2 === 1);
    if (words.length === 0) continue;
    const key = words.map(normalizeWord).join(" ");
    // The first entry wins when two normalize alike.
    if (!entries.has(key)) entries.set(key, item);
    longest = Math.max(longest, words.length);
  }
  return { entries, longest };
}

/** A run of the text: plain, or words that match an entry. */
export type Piece<T> = { text: string; entry?: T };

/** Splits the text into runs; the longest entry starting at a word wins. */
export function splitByEntries<T>(text: string, index: WordIndex<T>): Piece<T>[] {
  // Even indexes are separators, odd indexes are words.
  const parts = text.split(WORD);
  const pieces: Piece<T>[] = [];
  let plain = "";
  let i = 0;
  while (i < parts.length) {
    const match = i % 2 === 1 ? longestMatch(parts, i, index) : null;
    if (!match) {
      plain += parts[i];
      i++;
      continue;
    }
    if (plain) pieces.push({ text: plain });
    plain = "";
    pieces.push({ text: parts.slice(i, match.end).join(""), entry: match.entry });
    i = match.end;
  }
  if (plain) pieces.push({ text: plain });
  return pieces;
}

function longestMatch<T>(parts: string[], start: number, index: WordIndex<T>) {
  const words: string[] = [];
  let found: { entry: T; end: number } | null = null;
  for (let i = start; i < parts.length && words.length < index.longest; i += 2) {
    // Words of one entry stand apart by spaces only.
    if (i > start && !/^\s+$/u.test(parts[i - 1]!)) break;
    words.push(normalizeWord(parts[i]!));
    const entry = index.entries.get(words.join(" "));
    if (entry !== undefined) found = { entry, end: i + 1 };
  }
  return found;
}
