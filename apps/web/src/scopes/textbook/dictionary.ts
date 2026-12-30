// The order and the search of «Словарь»: plain functions, so their tests need no browser.
import { latinToCyrillic } from "@airepetitor/formats/serbian";
import { type Entry, alphabet, fromFirstLetter } from "@/shared/dictionaryWords.ts";
import type {
  Dictionary,
  DictionaryTopic,
  LanguageCode,
} from "../../../../../libs/contract/src/client/api.schemas.ts";

/** A Topic as a move names it. «Разобрать» is `unsorted`. */
export type TopicName = Pick<DictionaryTopic, "title" | "unsorted">;

/** The id of a Topic that `moveWord` adds: the app has not read its stored id yet. */
export const NEW_TOPIC = "new:";

/**
 * The Dictionary with a word in another Topic, to show a move before the Dictionary is read again. A
 * Topic it does not have takes its place: «Разобрать», the Topics in the order of the choices, then
 * the older ones.
 */
export function moveWord(dictionary: Dictionary, wordId: string, to: TopicName): Dictionary {
  const word = dictionary.topics.flatMap((t) => t.words).find((w) => w.id === wordId);
  if (!word) return dictionary;
  const topics = dictionary.topics.map((t) => ({
    ...t,
    words: t.words.filter((w) => w.id !== wordId),
  }));
  let target = topics.find((t) => t.title === to.title);
  if (!target) {
    const order = dictionary.choices.flatMap((g) => g.topics.map((t) => t.title));
    const place = ({ title, unsorted }: TopicName) => {
      if (unsorted) return -1;
      const at = order.indexOf(title);
      return at < 0 ? order.length : at;
    };
    target = {
      id: `${NEW_TOPIC}${to.title}`,
      title: to.title,
      ...(to.unsorted ? { unsorted: true } : {}),
      words: [],
    };
    const after = topics.findIndex((t) => place(t) > place(to));
    topics.splice(after < 0 ? topics.length : after, 0, target);
  }
  target.words.push(word);
  return { ...dictionary, topics };
}

/** The Dictionary with the mark «Знаю» put on a word or removed from it. */
export function markWord(dictionary: Dictionary, wordId: string, known: boolean): Dictionary {
  return {
    ...dictionary,
    topics: dictionary.topics.map((t) => ({
      ...t,
      words: t.words.map((w) => (w.id === wordId ? { ...w, known } : w)),
    })),
  };
}

const folded = (text: string) => text.normalize("NFC").toLowerCase().replaceAll("ё", "е");

/** The text from the start of each of its words: «под шею» gives «под шею» and «шею». */
const fromEachWord = (text: string) =>
  [...text.matchAll(/(?<![\p{L}\p{N}])[\p{L}\p{N}]/gu)].map((m) => text.slice(m.index));

/**
 * The words the typed text is the start of: of a learned word without its article, or of a word
 * in the Russian translation. The case of letters and a stress make no difference; a letter the
 * alphabet keeps apart stays apart. Serbian words are found in Latin and in Cyrillic.
 */
export function searchWords(entries: Entry[], query: string, language: LanguageCode): Entry[] {
  const typed = query.normalize("NFC").trim();
  if (!typed) return [];
  const begins = (word: string, start: string, { compare }: Intl.Collator) =>
    [word, fromFirstLetter(word)].some((w) => compare(w.slice(0, start.length), start) === 0);
  const latin = new Intl.Collator(alphabet(language, false), { sensitivity: "base" });
  const cyrillic = new Intl.Collator(alphabet(language, true), { sensitivity: "base" });
  const russian = folded(typed);
  return entries.filter(
    ({ word, translation }) =>
      begins(word.normalize("NFC"), typed, latin) ||
      (language === "sr" && begins(latinToCyrillic(word), latinToCyrillic(typed), cyrillic)) ||
      fromEachWord(folded(translation)).some((rest) => rest.startsWith(russian)),
  );
}
