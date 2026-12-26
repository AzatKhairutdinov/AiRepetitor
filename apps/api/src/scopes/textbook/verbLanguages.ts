// The languages whose verbs have tables, each with its own rules (ADR 0046, 0051). A language that
// is not here has no table, no button «Спряжение» and no «я» form of a table.
import {
  NO_FORM,
  type SerbianGroup,
  type VerbGroup,
  verbGroup,
  withoutSe,
} from "@airepetitor/formats/verbs";
import {
  SERBIAN_TABLE_ROWS,
  type SerbianTable,
  type SerbianTableRow,
  serbianBase,
  serbianExampleForms,
  serbianFirstPersonForm,
  serbianRegularTable,
  serbianSets,
} from "./serbianTable.ts";
import {
  TABLE_ROWS,
  type TableRow,
  type VerbTable,
  firstPersonForm,
  regularTable,
  spanishSets,
} from "./spanishTable.ts";

/** A table of one of the languages: the rows that its language has. */
export type AnyVerbTable = Partial<VerbTable>;

/** One set of forms of a verb. */
export interface AnyVerbSet {
  meanings: string[];
  source: string;
  table: AnyVerbTable;
  pair?: string;
  /** The names of the forms that are not known; empty for a full table. */
  missing: string;
}

interface VerbLanguage {
  /** The rows of the table with the name of each and of its cells. */
  rows: Partial<Record<TableRow, { name: string; cells: readonly string[] }>>;
  /** The number of the group file that holds the verb. */
  groupOf: (verb: string) => number;
  /** The sets of forms of a verb from the content of its group file. */
  sets: (verb: string, group: unknown) => AnyVerbSet[];
  regularTable: (verb: string, table: AnyVerbTable) => AnyVerbTable | undefined;
  firstPersonForm: (
    verb: string,
    table: AnyVerbTable,
  ) => { form: string; irregular: boolean } | undefined;
  /** The forms of a row that exist, as a sentence can have them. */
  exampleForms: (table: AnyVerbTable, row: TableRow) => string[];
}

const spanish: VerbLanguage = {
  rows: TABLE_ROWS,
  groupOf: (verb) => verbGroup(withoutSe(verb)),
  sets: (verb, group) => spanishSets(verb, group as VerbGroup),
  regularTable: (verb) => regularTable(verb),
  firstPersonForm: (verb, table) => firstPersonForm(verb, table as VerbTable),
  exampleForms: (table, row) =>
    (table[row] ?? []).filter((form): form is string => form !== null && form !== NO_FORM),
};

const serbian: VerbLanguage = {
  rows: SERBIAN_TABLE_ROWS,
  groupOf: (verb) => verbGroup(serbianBase(verb)),
  sets: (verb, group) => serbianSets(verb, group as SerbianGroup),
  regularTable: (verb, table) => serbianRegularTable(verb, table as SerbianTable),
  firstPersonForm: (verb, table) => serbianFirstPersonForm(verb, table as SerbianTable),
  exampleForms: (table, row) => serbianExampleForms(table as SerbianTable, row as SerbianTableRow),
};

export const VERB_LANGUAGES = { es: spanish, sr: serbian };

export type VerbLanguageCode = keyof typeof VERB_LANGUAGES;

export const VERB_LANGUAGE_CODES = Object.keys(VERB_LANGUAGES) as VerbLanguageCode[];

export const hasVerbTables = (language: string): language is VerbLanguageCode =>
  Object.hasOwn(VERB_LANGUAGES, language);
