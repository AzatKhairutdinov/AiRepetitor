// What differs between the languages with verb tables (ADR 0050, 0055, 0056, 0057): how the job reads the
// stored forms, what «Словарь» shows and what the examples of the cards need. Another language gets
// no table.
import {
  type Cell,
  type EnglishGroup,
  NO_FORM,
  type RowsGroup,
  type SerbianGroup,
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
import {
  PERSON_RULES,
  type PersonCode,
  type PersonTable,
  firstPersonForm as firstPersonOfPerson,
  personSets,
  plainVerb,
  singleForms,
} from "./personTable.ts";
import {
  SERBIAN_TABLE_ROWS,
  type SerbianTableRow,
  serbianBase,
  serbianExampleForms,
  serbianFirstPersonForm,
  serbianSets,
} from "./serbianTable.ts";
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
  /** The verb of the other aspect, when the sources name it. */
  pair?: string;
  /** The names of the forms that are not known; empty for a full table. */
  missing: string;
  /** The forms that the two sources differ on, with both; none or empty when they agree. */
  differs?: string;
  /** What the rules are not sure of: the reflexive forms or the helper verb of the past. */
  unsure?: "pronoun" | "helper";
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
  /** The forms of a card as a sentence can have them. */
  exampleForms: (table: Forms, row: string) => string[];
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
  /** The whole form, when the sentence splits it and the part is one word of it. */
  whole?: string;
}

const exists = (form: Cell): form is string => form !== null && form !== NO_FORM;

const existing = (table: Forms, row: string) => table[row]!.filter(exists);

/**
 * The forms of a tense, each with its person: «yo: conduzco, tú: conduces». `single` gives the forms
 * of a cell that stands for more than one.
 */
const withPersons = (
  table: Forms,
  row: string,
  cells: readonly string[],
  single = (form: string) => [form],
) =>
  table[row]!.flatMap((form, i) =>
    exists(form) ? single(form).map((one) => `${cells[i]}: ${one}`) : [],
  ).join(", ");

/** The «я» form of a verb, with the mark of a form that follows the rule. */
const firstPerson = (form: { form: string; irregular: boolean } | undefined) =>
  form ? { form: form.form, ...(form.irregular ? {} : { regularForm: true }) } : {};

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
  formsText: (table, row) => withPersons(table, row, TABLE_ROWS[row as TableRow].cells),
  exampleForms: existing,
  markFrom: () => 0,
  find: wholeWord,
  inDictionary: (verb, table) => firstPerson(firstPersonForm(verb, table as VerbTable)),
};

const english: VerbLanguage = {
  sourceWord: englishBase,
  sets: (verb, group) => englishSets(verb, group as EnglishGroup),
  cards: CARDS,
  exampleOnEachCard: true,
  formsText: (table, row) => existing(table, row).join(", "),
  exampleForms: existing,
  markFrom,
  find: wholeWord,
  inDictionary: (verb, table) => {
    const parts = principalParts(verb, table as EnglishTable);
    return parts ? { principalParts: parts } : {};
  },
};

const serbian: VerbLanguage = {
  sourceWord: serbianBase,
  sets: (verb, group) => serbianSets(verb, group as SerbianGroup),
  cards: Object.fromEntries(
    Object.entries(SERBIAN_TABLE_ROWS).map(([row, { name }]) => [row, name]),
  ),
  exampleOnEachCard: false,
  formsText: (table, row) =>
    withPersons(table, row, SERBIAN_TABLE_ROWS[row as SerbianTableRow].cells),
  exampleForms: (table, row) => serbianExampleForms(table, row as SerbianTableRow),
  markFrom: () => 0,
  find: wholeWord,
  inDictionary: (verb, table) => firstPerson(serbianFirstPersonForm(verb, table)),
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
  const { match } = words.toSorted((a, b) => b.word.length - a.word.length)[0]!;
  return { index: match!.index, 0: match![0], whole: form };
}

/** A language with a table by person, as Spanish. */
const byPerson = (language: PersonCode): VerbLanguage => {
  const { tenses, persons, imperative } = PERSON_RULES[language];
  const single = (form: string) => singleForms(language, form);
  return {
    sourceWord: (verb) => plainVerb(language, verb),
    sets: (verb, group) => personSets(language, verb, group as RowsGroup),
    cards: Object.fromEntries(tenses.map(([row, name]) => [row, name])),
    exampleOnEachCard: false,
    formsText: (table, row) =>
      withPersons(table, row, row === "imperative" ? imperative : persons, single),
    exampleForms: (table, row) => existing(table, row).flatMap(single),
    markFrom: () => 0,
    find: language === "de" ? germanForm : wholeWord,
    inDictionary: (verb, table) =>
      firstPerson(firstPersonOfPerson(language, verb, table as PersonTable)),
  };
};

/**
 * The languages with prepared sources of verb forms. Italian, Portuguese, Turkish, Japanese, Korean
 * and Chinese have no window (ADR 0056).
 */
export const VERB_LANGUAGES = {
  es: spanish,
  en: english,
  sr: serbian,
  fr: byPerson("fr"),
  de: byPerson("de"),
};

export type VerbLanguageCode = keyof typeof VERB_LANGUAGES;

export const VERB_LANGUAGE_CODES = Object.keys(VERB_LANGUAGES) as VerbLanguageCode[];

/** The rules of a language with verb tables; none for another. */
export const verbLanguage = (code: string): VerbLanguage | undefined =>
  Object.hasOwn(VERB_LANGUAGES, code) ? VERB_LANGUAGES[code as VerbLanguageCode] : undefined;
