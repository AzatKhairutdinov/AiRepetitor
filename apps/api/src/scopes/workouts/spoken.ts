// The phrase of «Повторите вслух» and the check of what the app heard: which words of the phrase the
// heard text has, in their order. Capitals and punctuation do not count, Latin and Cyrillic are one
// script of Serbian, and a number in digits equals the same number in words. The heard text can have
// more words. Nothing here judges how a word sounds.
import { cyrillicToLatin } from "@airepetitor/formats/serbian";
import type { SpokenWord } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { numberWords } from "./numberWords.ts";
import { type Word, plain, tokens } from "./tasks.ts";

/** A lesson example with more words than this is too long to say. */
const PHRASE_WORDS = 8;

/** More words than a number up to 9999 takes in any of the languages. */
const NUMBER_WORDS = 10;

/** What the Learner says for a word: its short lesson example, else the word with its article. */
export const phraseOf = ({ word, example }: Word): string =>
  example && tokens(example).length <= PHRASE_WORDS ? example : word;

/** The number that these words write in digits: «25», «1.000» or «1 000». */
function digits(words: readonly string[]): number | undefined {
  const text = words.join(" ");
  return /^(\d{1,4}|\d[ .,']\d{3})$/.test(text) ? Number(text.replace(/\D/g, "")) : undefined;
}

/** Whether two runs of words say the same. */
function sameAs(language: string) {
  const says = numberWords(language);
  return (a: readonly string[], b: readonly string[]): boolean => {
    if (a.length === 1 && b.length === 1 && a[0] === b[0]) return true;
    const [first, second] = [a.join(""), b.join("")];
    // Other runs of words are the same only through a hyphen or digits.
    if (!/[\d-]/.test(`${first}${second}`)) return false;
    // «grand-mère» and «grand mère» differ only in punctuation.
    if (first.replaceAll("-", "") === second.replaceAll("-", "")) return true;
    const [x, y] = [digits(a), digits(b)];
    if (x !== undefined) return y !== undefined ? x === y : says(b, x);
    return y !== undefined && says(a, y);
  };
}

/**
 * Each word of the phrase, found in the heard text or missing. Of all ways to line the two up in
 * order, it takes one that finds the most words of the phrase.
 */
export function spokenWords(phrase: string, heard: string, language: string): SpokenWord[] {
  const key = (word: string) => {
    const clean = plain(word, language);
    // Serbian comes out in Cyrillic; Latin is the one script both texts can be read in.
    return language === "sr" ? cyrillicToLatin(clean) : clean;
  };
  // A mark that stands alone, as before «?» in French, is no word.
  const words = phrase
    .split(/\s+/)
    .map((word) => ({ word, key: key(word) }))
    .filter((w) => w.key);
  const said = heard.split(/\s+/).map(key).filter(Boolean);
  const keys = words.map((w) => w.key);
  const same = sameAs(language);

  // `best[i][j]`: the most words of the phrase from `i` that the heard words from `j` have, and the
  // step that finds them: how many words of each side it takes.
  const best = Array.from({ length: keys.length + 1 }, () =>
    Array.from({ length: said.length + 1 }, () => ({ found: 0, take: 0, use: 0 })),
  );
  for (let i = keys.length - 1; i >= 0; i--) {
    for (let j = said.length; j >= 0; j--) {
      let step = { found: -1, take: 0, use: 0 };
      for (let take = 1; take <= Math.min(NUMBER_WORDS, keys.length - i); take++) {
        for (let use = 1; use <= Math.min(NUMBER_WORDS, said.length - j); use++) {
          // Only one side of a number takes many words: the other has its digits or its hyphen.
          if (take > 2 && use > 2) break;
          const found = take + best[i + take]![j + use]!.found;
          if (found > step.found && same(keys.slice(i, i + take), said.slice(j, j + use)))
            step = { found, take, use };
        }
      }
      const without = best[i + 1]![j]!.found;
      if (without > step.found) step = { found: without, take: 1, use: 0 };
      const later = j < said.length ? best[i]![j + 1]!.found : -1;
      if (later > step.found) step = { found: later, take: 0, use: 1 };
      best[i]![j] = step;
    }
  }

  const found = words.map(() => false);
  for (let i = 0, j = 0; i < keys.length;) {
    const { take, use } = best[i]![j]!;
    if (use > 0) found.fill(take > 0, i, i + take);
    i += take;
    j += use;
  }
  return words.map(({ word }, i) => ({ word, found: found[i]! }));
}
