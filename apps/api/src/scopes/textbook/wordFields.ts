// The article, preposition and example of a word as a model writes them, and the rules that remove
// a wrong one before the word goes into the Dictionary (ADR 0029). The rules never change the word
// or its translation and never drop the word. A word of a language with no rules keeps its fields.
import { z } from "zod";
import type {
  Digest,
  LanguageCode,
  TextbookDictionaryWord,
  TextbookEdit,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { TeamGetTextbookEditResponse as TextbookEditSchema } from "../../../../../libs/contract/src/server/api.zod.ts";
import { ruleTable, viewForms } from "../digest/index.ts";
import { FIXED_TOPICS } from "./topics.ts";

const PARTS_OF_SPEECH = ["noun", "verb", "adjective", "adverb", "preposition", "phrase"] as const;

/** A word as a model writes it: its part of speech is read for the rules and not stored. */
export type ModelWord = TextbookDictionaryWord & {
  partOfSpeech?: (typeof PARTS_OF_SPEECH)[number];
};

/** An edit as the Tutor answers it. */
export type ModelEdit = TextbookEdit & { dictionaryWords: ModelWord[] };

export const modelWordSchema = TextbookEditSchema.shape.dictionaryWords.element.extend({
  // A name outside the list counts as no Topic: it must not fail the whole edit.
  topic: z
    .enum(FIXED_TOPICS.map((t) => t.title))
    .optional()
    .catch(undefined),
  partOfSpeech: z.enum(PARTS_OF_SPEECH).optional(),
});

interface LanguageRules {
  /** The real articles. A Serbian word has none. */
  articles: readonly string[];
  /** Prepositions as `tokens` writes them: an example need not hold them. */
  prepositions: readonly string[];
  /** The reflexive pronoun as a word of its own: an example need not hold it. */
  reflexive: readonly string[];
  /** The reflexive ending of an infinitive: «levantarse», «alzarsi». */
  ending?: RegExp;
  /** The plurals of a word of up to three letters. */
  plurals: (word: string) => string[];
}

const list = (text: string) => text.split(" ");
const suffixed =
  (...endings: string[]) =>
  (word: string) =>
    endings.map((e) => word + e);

const RULES: Partial<Record<LanguageCode, LanguageRules>> = {
  es: {
    articles: list("el la los las un una unos unas"),
    prepositions: list(
      "a al ante bajo con contra de del desde durante en entre hacia hasta para por segun sin sobre tras",
    ),
    reflexive: ["se"],
    ending: /(?<=[aei]r)se$/,
    plurals: (w) => [`${w}s`, `${w}es`, w.replace(/z$/, "ces")],
  },
  en: {
    articles: list("a an the"),
    prepositions: list(
      "about after at before between by for from in into of on onto over through to under with without",
    ),
    reflexive: [],
    plurals: suffixed("s", "es"),
  },
  de: {
    articles: list("der die das den dem des ein eine einen einem einer eines"),
    prepositions: list(
      "am an ans auf aus bei beim bis durch fur gegen hinter im in ins mit nach neben ohne seit uber um unter vom von vor wegen zu zum zur zwischen",
    ),
    reflexive: ["sich"],
    plurals: suffixed("e", "en", "er", "n", "s"),
  },
  fr: {
    articles: [...list("le la les l' un une des du"), "de la", "de l'"],
    prepositions: list(
      "a apres au aux avant avec chez contre d dans de depuis derriere des devant du en entre envers par pour sans sous sur vers",
    ),
    reflexive: ["se", "s"],
    plurals: suffixed("s", "x"),
  },
  it: {
    articles: list("il lo la i gli le l' un uno una un' del dello della dei degli delle dell'"),
    prepositions: list(
      "a ad agli ai al all alla alle allo con d da dagli dai dal dall dalla dalle dallo degli dei del dell della delle dello di fra in negli nei nel nell nella nelle nello per senza su sugli sui sul sull sulla sulle sullo tra verso",
    ),
    reflexive: ["si"],
    ending: /(?<=[aeiu]r)si$/,
    plurals: (w) => [w.replace(/o$/, "i"), w.replace(/a$/, "e"), w.replace(/e$/, "i")],
  },
  sr: {
    articles: [],
    prepositions: list(
      "bez do iz iza izmedu između ka kod kroz medu među na nad niz o od oko po pod posle pre preko pred pri prema radi s sa u uz za zbog",
    ),
    reflexive: ["se", "се"],
    plurals: (w) => [
      ...suffixed("i", "e", "a", "ovi", "evi")(w),
      w.replace(/a$/, "e"),
      w.replace(/[eo]$/, "a"),
    ],
  },
};

const APOSTROPHES = /[’‘ʼ´`]/g;
/** Lower case with one kind of apostrophe. */
const lower = (s: string) => s.toLowerCase().replace(APOSTROPHES, "'");
/** The words of a text in lower case without accents; an elided article is a word of its own. */
const tokens = (s: string) =>
  lower(s.normalize("NFD").replace(/\p{M}/gu, "")).match(/[\p{L}\p{N}]+/gu) ?? [];

const isArticle = (article: string, rules: LanguageRules) =>
  // A pair such as «el/la» is real when both parts are.
  lower(article)
    .split("/")
    .every((part) => rules.articles.includes(part.trim().replace(/\s+/g, " ")));

/** A word of up to this many letters is a form of itself and of its plural only. */
const SHORT = 3;
/** Forms of a longer word begin with the same letters, at least this many… */
const STEM = 3;
/** …and differ by an ending of at most this many letters. */
const ENDING = 3;

function isForm(word: string, found: string, rules: LanguageRules): boolean {
  if (word === found) return true;
  if (word.length <= SHORT) return rules.plurals(word).includes(found);
  let same = 0;
  while (same < word.length && word[same] === found[same]) same++;
  return same >= STEM && word.length - same <= ENDING && found.length - same <= ENDING;
}

/** `found` is a word of the entry or a form of it, with its reflexive ending or without. */
const matches = (word: string, found: string, rules: LanguageRules) =>
  isForm(word, found, rules) ||
  (!!rules.ending && isForm(word.replace(rules.ending, ""), found, rules));

/** The example holds every main word of the entry, or a form of it. */
function holdsWord(word: string, example: string, rules: LanguageRules): boolean {
  const all = tokens(word);
  const skipped = new Set([
    ...rules.articles.flatMap(tokens),
    ...rules.prepositions,
    ...rules.reflexive,
  ]);
  const main = all.filter((w) => !skipped.has(w));
  const found = tokens(example);
  // An entry that is itself a preposition or an article has no other word to look for.
  return (main.length ? main : all).every((w) => found.some((f) => matches(w, f, rules)));
}

/** «d'» is how French and Italian write «de» and «di» before a vowel. */
const samePreposition = (preposition: string, found: string) =>
  found === preposition || (found === "d" && (preposition === "de" || preposition === "di"));

/** `text` has the preposition right after `before` words that all pass `fits`. */
const follows = (
  text: readonly string[],
  preposition: readonly string[],
  before: number,
  fits: (found: string, i: number) => boolean,
) =>
  text.some(
    (_, start) =>
      start + before + preposition.length <= text.length &&
      text.slice(start, start + before).every(fits) &&
      preposition.every((p, i) => samePreposition(p, text[start + before + i]!)),
  );

/** Where a phrase of the lesson notes ends. */
const PHRASE_END = /[.!?…;,—→|]| [-–] /;

/**
 * The phrases of a Digest that can give a word with its preposition: its word list, rules, tables
 * and the right forms of its views. A row of a table is one phrase. Examples and mistakes are not
 * searched.
 */
const phrasesOf = (digest: Digest) =>
  [
    ...digest.words.flatMap((w) => [w.word, w.note ?? ""]),
    ...digest.blocks.flatMap((b) => {
      const table = ruleTable(b);
      return [
        ...b.rules,
        ...(table?.columns ?? []),
        ...(table?.rows ?? []).map((row) =>
          row.map((cell) => cell.segments.map((s) => s.text).join("")).join(" "),
        ),
        ...viewForms(b.view ?? {}).map((f) => f.form),
      ];
    }),
  ]
    // Stars mark the changing part of a word.
    .flatMap((line) => line.replaceAll("*", "").split(PHRASE_END))
    .map(tokens);

/** A Digest has the word, in any form, directly before the preposition. */
function isGiven(
  word: readonly string[],
  preposition: readonly string[],
  digests: readonly Digest[],
  rules: LanguageRules,
): boolean {
  return digests
    .flatMap(phrasesOf)
    .some((phrase) =>
      follows(phrase, preposition, word.length, (found, i) => matches(word[i]!, found, rules)),
    );
}

/**
 * The word without its part of speech and without a wrong article, preposition or example.
 * `digests` are those of the Materials that give the word.
 */
export function cleanWord<T extends Omit<ModelWord, "topic">>(
  item: T,
  language: LanguageCode,
  digests: readonly Digest[],
): T {
  const cleaned = { ...item };
  delete cleaned.partOfSpeech;
  const rules = RULES[language];
  if (!rules) return cleaned;

  const { partOfSpeech, article, preposition, example } = item;
  const keepArticle =
    !!article && isArticle(article, rules) && (!partOfSpeech || partOfSpeech === "noun");
  if (!keepArticle) delete cleaned.article;
  if (preposition) {
    // With no part of speech, a real article tells a noun.
    const noun = partOfSpeech === "noun" || keepArticle;
    const word = tokens(item.word);
    const wanted = tokens(preposition);
    const repeated = follows(word, wanted, 0, () => true);
    if (noun || repeated || !isGiven(word, wanted, digests, rules)) delete cleaned.preposition;
  }
  if (example && !holdsWord(item.word, example, rules)) delete cleaned.example;
  return cleaned;
}

/** The Tutor's edit with its words cleaned by the Digest it was written from. */
export const cleanEdit = (
  edit: ModelEdit,
  language: LanguageCode,
  digest: Digest,
): TextbookEdit => ({
  ...edit,
  dictionaryWords: edit.dictionaryWords.map((w) => cleanWord(w, language, [digest])),
});
