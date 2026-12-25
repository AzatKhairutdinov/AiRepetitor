// The article, preposition and example of a word as a model writes them, and the rules that remove
// a wrong one before the word goes into the Dictionary (ADR 0029). The rules never change the word
// or its translation and never drop the word. A word of a language with no rules keeps its fields.
// A word of a lesson (ADR 0033) also loses an example that only a recording has (ADR 0041).
import type { LessonWord } from "@airepetitor/flows";
import { cyrillicToLatin } from "@airepetitor/formats/serbian";
import { z } from "zod";
import type { Digest, LanguageCode } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { type SourceInput, ruleTable, viewForms } from "../digest/index.ts";
import { FIXED_TOPICS } from "./topics.ts";

const PARTS_OF_SPEECH = ["noun", "verb", "adjective", "adverb", "preposition", "phrase"] as const;

/** A word as a model writes it. Its part of speech is read for the rules and not stored. */
export const modelWordSchema = z.object({
  // A name outside the list counts as no Topic: it must not fail the whole answer.
  topic: z
    .enum(FIXED_TOPICS.map((t) => t.title))
    .optional()
    .catch(undefined),
  word: z.string(),
  translation: z.string(),
  article: z.string().optional(),
  preposition: z.string().optional(),
  example: z.string().optional(),
  partOfSpeech: z.enum(PARTS_OF_SPEECH).optional().catch(undefined),
});

export type ModelWord = z.infer<typeof modelWordSchema>;

/** A word of a lesson as the Tutor writes it (content/tutor/words.md). */
export const modelLessonWordSchema = modelWordSchema.extend({
  /** The «я» form of a verb. */
  form: z.string().optional(),
  /** The form of the word that stands in the example. */
  used: z.string().optional(),
});

export type ModelLessonWord = z.infer<typeof modelLessonWordSchema>;

/** A form is a word or two: a longer answer explains something. */
const FORM_LENGTH = 60;

/** No learned language is written in Cyrillic here: Serbian is stored in Latin letters. */
export const fitsForm = (form: string) =>
  form.length <= FORM_LENGTH && !/\p{Script=Cyrillic}/u.test(form);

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
const tokens = (s: string): string[] =>
  lower(s.normalize("NFD").replace(/\p{M}/gu, "")).match(/[\p{L}\p{N}]+/gu) ?? [];

const isArticle = (article: string, rules: LanguageRules) =>
  // A pair such as «el/la» is real when both parts are.
  lower(article)
    .split("/")
    .every((part) => rules.articles.includes(part.trim().replace(/\s+/g, " ")));

/** The articles of a language with rules. */
export const articlesOf = (language: LanguageCode): readonly string[] =>
  RULES[language]?.articles ?? [];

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

/** The phrases of a Source text: its lines, cut where a phrase ends. */
const textPhrases = (text: string) =>
  text
    .replaceAll("*", "")
    .split("\n")
    .flatMap((line) => line.split(PHRASE_END))
    .map(tokens);

/** A Digest or a Source text has one of `heads`, in any form, directly before the preposition. */
function isGiven(
  heads: readonly string[][],
  preposition: readonly string[],
  phrases: readonly string[][],
  rules: LanguageRules,
): boolean {
  return heads.some((head) =>
    phrases.some((phrase) =>
      follows(phrase, preposition, head.length, (found, i) => matches(head[i]!, found, rules)),
    ),
  );
}

/** What a word of a lesson has beside its Digest. */
interface Lesson {
  /** The Source texts: the preposition may stand in them only. */
  texts: readonly string[];
  /** Forms of the word the Tutor found: the preposition may follow one of them. */
  forms: readonly string[];
}

/**
 * The word without its part of speech and without a wrong article, preposition or example.
 * `digests` are those of the Materials that give the word.
 */
export function cleanWord<T extends Omit<ModelWord, "topic">>(
  item: T,
  language: LanguageCode,
  digests: readonly Digest[],
  lesson: Lesson = { texts: [], forms: [] },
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
    const given = () =>
      isGiven(
        [word, ...lesson.forms.map(tokens).filter((form) => form.length)],
        wanted,
        [...digests.flatMap(phrasesOf), ...lesson.texts.flatMap(textPhrases)],
        rules,
      );
    if (noun || repeated || !given()) delete cleaned.preposition;
  }
  if (example && !holdsWord(item.word, example, rules)) delete cleaned.example;
  return cleaned;
}

// --- A word of a lesson (ADR 0033) ---------------------------------------------------------------

/** Languages that glue endings to a word: a form is looked for as a piece of the text. */
const GLUED: ReadonlySet<LanguageCode> = new Set(["zh", "ja", "ko", "tr"]);
/** Languages that write no spaces between words. */
const UNSPACED: ReadonlySet<LanguageCode> = new Set(["zh", "ja"]);

/** The pronouns a «я» form is written with: an example need not hold them. */
const FIRST_PERSON = new Set(list("yo je j io eu ich ja me m mi mich se"));

/** The letters and digits of a text in lower case, its accents kept. */
const exact = (s: string) =>
  lower(s.normalize("NFC").replace(/[*_]/g, "")).match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];

/** The stamp of the time that starts each line of the text of a recording. */
const TIMESTAMP = /^\[[\d:]+\]/gm;

/**
 * Finds whether a phrase is heard only: it stands word for word in the text of a recording and in no
 * written file. Speech recognition may have garbled it. A line of a recording may cut a sentence, so
 * its whole text is one line. A paragraph of a written file is one line.
 */
export function heardOnly(language: LanguageCode, sources: readonly SourceInput[]) {
  const gap = UNSPACED.has(language) ? "" : " ";
  // Serbian words are stored in Latin letters; a file may hold them in Cyrillic.
  const inLatin = (s: string) => (language === "sr" ? cyrillicToLatin(s) : s);
  const squeeze = (s: string) => `${gap}${exact(inLatin(s)).join(gap)}${gap}`;
  const recorded = sources
    .filter((s) => s.recording)
    .map((s) => squeeze(s.text.replace(TIMESTAMP, "")));
  const written = sources
    .filter((s) => !s.recording)
    .flatMap((s) => s.text.split(/\n\s*\n/))
    .map(squeeze);
  return (phrase: string) => {
    if (!exact(phrase).length) return false;
    const wanted = squeeze(phrase);
    const stands = (line: string) => line.includes(wanted);
    return recorded.some(stands) && !written.some(stands);
  };
}

/** The «я» form without its pronouns, and the form the Tutor found in the lesson. */
const formsOf = (item: ModelLessonWord) => [
  tokens(item.form ?? "")
    .filter((w) => !FIRST_PERSON.has(w))
    .join(" "),
  item.used ?? "",
];

/** The example holds the word, its «я» form or the form the Tutor found in it. */
function showsWord(item: ModelLessonWord, example: string, language: LanguageCode): boolean {
  const forms = formsOf(item);
  const found = tokens(example);
  const holds = (form: string) => {
    const wanted = tokens(form);
    if (!wanted.length) return false;
    return GLUED.has(language)
      ? found.join("").includes(wanted.join(""))
      : wanted.every((w) => found.includes(w));
  };
  const rules = RULES[language];
  if (rules && holdsWord(item.word, example, rules)) return true;
  return (rules ? forms : [item.word, ...forms]).some(holds);
}

/**
 * The form to store with a word: the one to show, an empty text when there is none, no value when
 * it is not checked yet (verbForms.ts checks it then). Chinese verbs have no forms.
 */
function storedForm(item: ModelLessonWord, language: LanguageCode): string | undefined {
  if (language === "zh" || (item.partOfSpeech && item.partOfSpeech !== "verb")) return "";
  const form = item.form?.trim() ?? "";
  if (!form) return item.partOfSpeech ? "" : undefined;
  return fitsForm(form) ? form : undefined;
}

/**
 * A word of a lesson as it goes into the Dictionary: with the article, preposition and example that
 * pass the rules, and the form of a verb. An example need not stand in the lesson: the Tutor may
 * write one. `isHeardOnly` is of `heardOnly` with the Source texts of the lesson.
 */
export function cleanLessonWord(
  item: ModelLessonWord,
  language: LanguageCode,
  digest: Digest,
  sources: readonly string[],
  isHeardOnly: (phrase: string) => boolean,
): LessonWord {
  const optional = (value: string | undefined) => value?.trim() || undefined;
  const word = item.word.trim();
  // Checked apart: an irregular form of the word in the example does not look like the word.
  const example = optional(item.example);
  const { article, preposition } = cleanWord(
    {
      word,
      translation: item.translation,
      partOfSpeech: item.partOfSpeech,
      article: optional(item.article),
      preposition: optional(item.preposition),
    },
    language,
    [digest],
    { texts: language === "sr" ? sources.map(cyrillicToLatin) : sources, forms: formsOf(item) },
  );
  const form = storedForm(item, language);
  return {
    ...(item.topic ? { topic: item.topic } : {}),
    word,
    translation: item.translation.trim(),
    ...(article ? { article } : {}),
    ...(preposition ? { preposition } : {}),
    ...(example && !isHeardOnly(example) && showsWord(item, example, language) ? { example } : {}),
    ...(form === undefined ? {} : { form }),
  };
}
