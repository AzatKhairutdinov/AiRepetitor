// The order and the search of «Словарь»: plain functions, so their tests need no browser.
import { latinToCyrillic } from "@airepetitor/formats/serbian";
import type {
  Dictionary,
  DictionaryTopic,
  DictionaryWord,
  LanguageCode,
} from "../../../../../libs/contract/src/client/api.schemas.ts";

/** A word of the Dictionary with the Topic it belongs to. */
export type Entry = DictionaryWord & { topicId: string; topic: string };

/** «Поиск по-испански или по-русски»: each learned language in this form. */
export const IN_LANGUAGE: Record<LanguageCode, string> = {
  en: "по-английски",
  es: "по-испански",
  fr: "по-французски",
  de: "по-немецки",
  it: "по-итальянски",
  pt: "по-португальски",
  zh: "по-китайски",
  ja: "по-японски",
  ko: "по-корейски",
  tr: "по-турецки",
  sr: "по-сербски",
};

const MAX_SUGGESTIONS = 8;

/**
 * The alphabet to order and compare words by. Serbian in Latin takes the Croatian rules: the same
 * letters in the same order, with č, ć, dž, đ, lj, nj, š and ž apart. The rules of «sr» are those of
 * the Cyrillic alphabet.
 */
function alphabet(language: LanguageCode, cyrillic: boolean): string {
  if (language !== "sr") return language;
  return cyrillic ? "sr-Cyrl" : "hr";
}

/** A word from its first letter or digit: «¿qué?» is ordered and found as «qué?». */
const fromFirstLetter = (word: string) => word.normalize("NFC").replace(/^[^\p{L}\p{N}]+/u, "");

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

/** The letter a word stands under. */
function letterOf(word: string, language: LanguageCode, cyrillic: boolean): string {
  const text = fromFirstLetter(word);
  // Serbian lj, nj and dž are one letter each.
  const digraph = language === "sr" ? /^(lj|nj|dž)/i.exec(text)?.[0].toLowerCase() : undefined;
  if (digraph) return `${digraph[0]!.toUpperCase()}${digraph.slice(1)}`;
  const [first = ""] = text;
  const [plain = ""] = first.normalize("NFD");
  // «á» stands under A, but «ñ», «č» and «š» are letters of their own: the alphabet tells which.
  const same = new Intl.Collator(alphabet(language, cyrillic), { sensitivity: "base" });
  return (same.compare(first, plain) === 0 ? plain : first).toLocaleUpperCase(language);
}

/** The words of an ordered list under their letter headings, in the order of the list. */
export function byLetter(
  entries: Entry[],
  language: LanguageCode,
  cyrillic: boolean,
): { letter: string; entries: Entry[] }[] {
  const groups = new Map<string, Entry[]>();
  for (const entry of entries) {
    const shown = cyrillic ? latinToCyrillic(entry.word) : entry.word;
    const letter = letterOf(shown, language, cyrillic);
    const group = groups.get(letter);
    if (group) group.push(entry);
    else groups.set(letter, [entry]);
  }
  return [...groups].map(([letter, words]) => ({ letter, entries: words }));
}

const folded = (text: string) => text.normalize("NFC").toLowerCase().replaceAll("ё", "е");

/** The text from the start of each of its words: «под шею» gives «под шею» and «шею». */
const fromEachWord = (text: string) =>
  [...text.matchAll(/(?<![\p{L}\p{N}])[\p{L}\p{N}]/gu)].map((m) => text.slice(m.index));

/**
 * The first words the typed text is the start of: of a learned word without its article, or of a word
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
  return entries
    .filter(
      ({ word, translation }) =>
        begins(word.normalize("NFC"), typed, latin) ||
        (language === "sr" && begins(latinToCyrillic(word), latinToCyrillic(typed), cyrillic)) ||
        fromEachWord(folded(translation)).some((rest) => rest.startsWith(russian)),
    )
    .slice(0, MAX_SUGGESTIONS);
}
