// The phrase of «Переведите вслух» and the check of code: whether the heard text is that phrase, with
// all its words in their order and no other word. Capitals and punctuation do not count, Latin and
// Cyrillic are one script of Serbian, and a number in digits equals the same number in words. Code
// cannot see that another text means the same: the model judges it (judge.ts).
import { cyrillicToLatin } from "@airepetitor/formats/serbian";
import { numberWords } from "./numberWords.ts";
import { type Word, plain, tokens } from "./tasks.ts";

/** A lesson example with more words than this is too long to say. */
const PHRASE_WORDS = 8;

/** More words than a number up to 9999 takes in any of the languages. */
const NUMBER_WORDS = 10;

/**
 * What the Learner says about a word, and the Russian the screen shows for it: a short lesson example
 * with its Russian, else the word with its article. `ofWord` says that it is the word.
 */
export function phraseOf({ word, translation, example, exampleTranslation }: Word): {
  phrase: string;
  russian: string;
  ofWord: boolean;
} {
  return example && exampleTranslation && tokens(example).length <= PHRASE_WORDS
    ? { phrase: example, russian: exampleTranslation, ofWord: false }
    : { phrase: word, russian: translation, ofWord: true };
}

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

/** Whether the heard text has every word of the phrase in order, and no other word. */
export function saysPhrase(phrase: string, heard: string, language: string): boolean {
  const key = (word: string) => {
    const clean = plain(word, language);
    // Serbian comes out in Cyrillic; Latin is the one script both texts can be read in.
    return language === "sr" ? cyrillicToLatin(clean) : clean;
  };
  // A mark that stands alone, as before «?» in French, is no word.
  const keys = (text: string) => text.split(/\s+/).map(key).filter(Boolean);
  const [words, said] = [keys(phrase), keys(heard)];
  const same = sameAs(language);

  // `rest[i][j]`: the words of the phrase from `i` and the heard words from `j` say the same.
  const rest = Array.from({ length: words.length + 1 }, () =>
    Array.from({ length: said.length + 1 }, () => false),
  );
  rest[words.length]![said.length] = true;
  for (let i = words.length - 1; i >= 0; i--) {
    for (let j = said.length - 1; j >= 0; j--) {
      for (let take = 1; take <= Math.min(NUMBER_WORDS, words.length - i); take++) {
        for (let use = 1; use <= Math.min(NUMBER_WORDS, said.length - j); use++) {
          // Only one side of a number takes many words: the other has its digits or its hyphen.
          if (take > 2 && use > 2) break;
          rest[i]![j] ||=
            rest[i + take]![j + use]! && same(words.slice(i, i + take), said.slice(j, j + use));
        }
      }
    }
  }
  return rest[0]![0]!;
}
