// What differs between the languages with verb tables (ADR 0046, 0051, 0052): how the job reads the
// stored forms, what «Словарь» shows and what the examples of the cards need. Another language gets
// no table.
import {
  type Cell,
  type EnglishGroup,
  NO_FORM,
  type RowsGroup,
  type VerbGroup,
} from "@airepetitor/formats/verbs";
import type { DictionaryWord } from "../../../../../libs/contract/src/server/api.schemas.ts";
import {
  CARDS,
  type EnglishTable,
  englishBase,
  englishSets,
  markFrom,
  principalParts,
} from "./englishTable.ts";
import { wholeWord } from "../../shared/wholeWord.ts";
import { PERSON_RULES, type PersonCode, personSets, plainVerb } from "./personTable.ts";
import { ROW_RULES, type RowCode, rowSets } from "./rowTable.ts";
import {
  TABLE_ROWS,
  type TableRow,
  type VerbTable,
  firstPersonForm,
  spanishSets,
} from "./spanishTable.ts";

/** The forms of a verb by row, as its record stores them. */
export type Forms = Record<string, Cell[]>;

/** One set of forms of a verb. */
export interface VerbSet {
  meanings: string[];
  /** Where the forms come from, e.g. «wiktionary+agid». */
  source: string;
  table: Forms;
  /** The names of the forms that are not known; empty for a full table. */
  missing: string;
}

interface VerbLanguage {
  /** The verb as the sources write it. */
  sourceWord: (verb: string) => string;
  /** The sets of forms of a verb, from the group file that holds its `sourceWord`. */
  sets: (verb: string, group: unknown) => VerbSet[];
  /** The tenses that have a card by their rows, with the names that the Tutor answers with. */
  cards: Record<string, string>;
  /** Whether each card gets an example; else only the card of a passed tense. */
  exampleOnEachCard: boolean;
  /** The forms of a card as the Tutor reads them. */
  formsText: (table: Forms, row: string) => string;
  /** Where the part that the window marks starts in a form of a card. */
  markFrom: (row: string, form: string) => number;
  /** Where a sentence has this form of a tense: the place and the part to mark. */
  find: (sentence: string, form: string, row: string) => Match | null;
  /** What «Словарь» shows for a verb with this table. */
  inDictionary: (
    verb: string,
    table: Forms,
  ) => Pick<DictionaryWord, "form" | "regularForm" | "principalParts">;
}

/** A part of a sentence: where it starts and its text, as a match of a regular expression. */
interface Match {
  index: number;
  0: string;
}

const exists = (form: Cell): form is string => form !== null && form !== NO_FORM;

const spanish: VerbLanguage = {
  sourceWord: (verb) => verb,
  sets: (verb, group) => spanishSets(verb, group as VerbGroup),
  // Each row of the verb table but the head.
  cards: Object.fromEntries(
    Object.entries(TABLE_ROWS)
      .filter(([row]) => row !== "gerund" && row !== "participle")
      .map(([row, { name }]) => [row, name]),
  ),
  exampleOnEachCard: false,
  formsText: (table, row) => {
    const { cells } = TABLE_ROWS[row as TableRow];
    return table[row]!.flatMap((form, i) => (exists(form) ? [`${cells[i]}: ${form}`] : [])).join(
      ", ",
    );
  },
  markFrom: () => 0,
  find: wholeWord,
  inDictionary: (verb, table) => {
    const yo = firstPersonForm(verb, table as VerbTable);
    return yo ? { form: yo.form, ...(yo.irregular ? {} : { regularForm: true }) } : {};
  },
};

const english: VerbLanguage = {
  sourceWord: englishBase,
  sets: (verb, group) => englishSets(verb, group as EnglishGroup),
  cards: CARDS,
  exampleOnEachCard: true,
  formsText: (table, row) => table[row]!.filter(exists).join(", "),
  markFrom,
  find: wholeWord,
  inDictionary: (verb, table) => {
    const parts = principalParts(verb, table as EnglishTable);
    return parts ? { principalParts: parts } : {};
  },
};

/**
 * A German sentence splits «habe gekauft» and «stehe auf»: each word of the form must be there, and
 * the window marks the longest one, the verb itself.
 */
function germanForm(sentence: string, form: string): Match | null {
  const whole = wholeWord(sentence, form);
  if (whole) return whole;
  const words = form.split(" ").map((word) => ({ word, match: wholeWord(sentence, word) }));
  if (words.some(({ match }) => !match)) return null;
  return words.toSorted((a, b) => b.word.length - a.word.length)[0]!.match;
}

/** Japanese writes no spaces, so a form is a part of the text. */
function japaneseForm(sentence: string, form: string, row: string): Match | null {
  const index = sentence.indexOf(form);
  // «ません» is also the start of «ませんでした», the card of the past.
  if (index < 0 || (row === "negative" && sentence.startsWith("でした", index + form.length)))
    return null;
  return { index, 0: form };
}

/** A language with a table by person, as Spanish. */
const byPerson = (language: PersonCode): VerbLanguage => {
  const { tenses, persons, imperative } = PERSON_RULES[language];
  return {
    sourceWord: (verb) => plainVerb(language, verb),
    sets: (verb, group) => personSets(language, verb, group as RowsGroup),
    cards: Object.fromEntries(tenses.map(([row, name]) => [row, name])),
    exampleOnEachCard: false,
    formsText: (table, row) => {
      const cells = row === "imperative" ? imperative : persons;
      return table[row]!.flatMap((form, i) => (exists(form) ? [`${cells[i]}: ${form}`] : [])).join(
        ", ",
      );
    },
    markFrom: () => 0,
    find: language === "de" ? germanForm : wholeWord,
    inDictionary: () => ({}),
  };
};

/** A language with a row of forms and example cards, as English. */
const byRow = (language: RowCode): VerbLanguage => ({
  sourceWord: (verb) => verb,
  sets: (verb, group) => rowSets(language, verb, group as RowsGroup),
  cards: ROW_RULES[language].cards,
  exampleOnEachCard: true,
  formsText: (table, row) => table[row]!.filter(exists).join(", "),
  markFrom: () => 0,
  find: language === "ja" ? japaneseForm : wholeWord,
  inDictionary: () => ({}),
});

/**
 * The languages with prepared sources of verb forms. Serbian is its own task and Chinese verbs do
 * not change (ADR 0052).
 */
export const VERB_LANGUAGES = {
  es: spanish,
  en: english,
  fr: byPerson("fr"),
  de: byPerson("de"),
  it: byPerson("it"),
  pt: byPerson("pt"),
  tr: byPerson("tr"),
  ja: byRow("ja"),
  ko: byRow("ko"),
};

export type VerbLanguageCode = keyof typeof VERB_LANGUAGES;

export const VERB_LANGUAGE_CODES = Object.keys(VERB_LANGUAGES) as VerbLanguageCode[];

/** The rules of a language with verb tables; none for another. */
export const verbLanguage = (code: string): VerbLanguage | undefined =>
  Object.hasOwn(VERB_LANGUAGES, code) ? VERB_LANGUAGES[code as VerbLanguageCode] : undefined;
