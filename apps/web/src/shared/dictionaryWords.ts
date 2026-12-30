// The words of «Словарь» as the page and its downloaded file write and order them.
import { latinToCyrillic } from "@airepetitor/formats/serbian";
import type {
  Dictionary,
  DictionaryTopic,
  DictionaryWord,
  LanguageCode,
} from "../../../../libs/contract/src/client/api.schemas.ts";

/** A word of the Dictionary with the Topic it belongs to. */
export type Entry = DictionaryWord & { topicId: string; topic: string };

/**
 * The alphabet to order and compare words by. Serbian in Latin takes the Croatian rules: the same
 * letters in the same order, with č, ć, dž, đ, lj, nj, š and ž apart. The rules of «sr» are those of
 * the Cyrillic alphabet.
 */
export function alphabet(language: LanguageCode, cyrillic: boolean): string {
  if (language !== "sr") return language;
  return cyrillic ? "sr-Cyrl" : "hr";
}

/** A word from its first letter or digit: «¿qué?» is ordered and found as «qué?». */
export const fromFirstLetter = (word: string) =>
  word.normalize("NFC").replace(/^[^\p{L}\p{N}]+/u, "");

/** The word with its article: «la almohada», «l’eau». */
export function headword({ word, article }: { word: string; article?: string }): string {
  if (!article) return word;
  return /['’]$/.test(article) ? `${article}${word}` : `${article} ${word}`;
}

/**
 * Every word of the Dictionary in one list, in the alphabetical order of the script on the screen.
 * The article is no part of the word, so it does not change the order; a stress mark does not either.
 */
export function alphabetical(
  dictionary: Dictionary,
  language: LanguageCode,
  cyrillic: boolean,
): Entry[] {
  const { compare } = new Intl.Collator(alphabet(language, cyrillic));
  const key = (entry: Entry) =>
    fromFirstLetter(cyrillic ? latinToCyrillic(entry.word) : entry.word);
  return dictionary.topics
    .flatMap((t) => t.words.map((w) => ({ ...w, topicId: t.id, topic: t.title })))
    .sort((a, b) => compare(key(a), key(b)));
}

/** The order of the names of the Topics on the screen. */
const byTitle = new Intl.Collator("ru");

/** The Topics that hold words, as «Словарь» lists them: «Разобрать» first, then the rest by name. */
export function listedTopics(dictionary: Dictionary): DictionaryTopic[] {
  return dictionary.topics
    .filter((t) => t.words.length > 0)
    .toSorted(
      (a, b) => Number(!!b.unsorted) - Number(!!a.unsorted) || byTitle.compare(a.title, b.title),
    );
}

/** The «я» pronoun at the start of a verb form, as each language writes it. */
const PRONOUN = /^(?:(?:yo|je|eu|io|ich|ja) |j['’])/;

/** A verb form cut after its pronoun. The pronoun is the same for every verb, so it is not red. */
export function splitForm(form: string): [pronoun: string, rest: string] {
  const pronoun = form.match(PRONOUN)?.[0] ?? "";
  return [pronoun, form.slice(pronoun.length)];
}
