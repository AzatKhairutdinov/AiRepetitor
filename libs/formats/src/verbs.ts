// The stored forms of verbs (ADR 0046, 0047). The build command (`scripts/build-verbs.ts`) writes
// them into the file storage, one file for each group of verbs. The background job of «Словарь»
// reads the one file that holds its verb.

/** The rows of a stored verb and the number of cells of each. */
export const VERB_ROWS = {
  gerund: 1,
  participle: 1,
  // yo, tú, él/ella, nosotros, vosotros, ellos/ellas.
  present: 6,
  preterite: 6,
  imperfect: 6,
  future: 6,
  conditional: 6,
  subjunctivePresent: 6,
  subjunctiveImperfect: 6,
  // tú, usted, nosotros, vosotros, ustedes.
  imperative: 5,
} as const;

export type VerbRow = keyof typeof VERB_ROWS;

export const VERB_ROW_NAMES = Object.keys(VERB_ROWS) as VerbRow[];

/** The cell of a form that does not exist. */
export const NO_FORM = "-";

/** A form, `NO_FORM`, or null when the source lacks it. */
export type Cell = string | null;

export type VerbCells = Record<VerbRow, Cell[]>;

/** One set of forms of a verb. */
export interface SourceEntry {
  /** The meanings of the entry, in the words of Wiktionary. None for a verb of FreeLing only. */
  meanings: string[];
  source: "wiktionary" | "freeling" | "wiktionary+freeling";
  cells: VerbCells;
  /** The forms that carry the reflexive pronoun at their end, for a verb that can take one. */
  joined?: { gerund: Cell[]; imperative: Cell[] };
}

/** The content of one group file: the sets of forms of each verb of the group. */
export type VerbGroup = Record<string, SourceEntry[]>;

/** The forms of an English verb besides the base form, which is the verb itself (ADR 0046, 0051). */
export const ENGLISH_FORMS = ["third", "past", "participle", "ing"] as const;

export type EnglishForm = (typeof ENGLISH_FORMS)[number];

/** One set of forms of an English verb. */
export interface EnglishEntry {
  /** The meanings of the entry, in the words of Wiktionary. Only a verb with two sets has them. */
  meanings: string[];
  source: "wiktionary" | "agid" | "wiktionary+agid";
  /** One cell for each form; only the past of «be» has two, «was» and «were». */
  forms: Record<EnglishForm, Cell[]>;
}

/** The content of one group file of English. */
export type EnglishGroup = Record<string, EnglishEntry[]>;

export const emptyCells = (): VerbCells =>
  Object.fromEntries(
    VERB_ROW_NAMES.map((row) => [row, Array<Cell>(VERB_ROWS[row]).fill(null)]),
  ) as VerbCells;

/** «ponerse» is «poner», and «darse cuenta» is «dar cuenta». Another verb comes back as it is. */
export const withoutSe = (verb: string) => verb.replace(/^(\S*?(?:ar|er|ir|ír))se(?=\s|$)/, "$1");

/** About 50 verbs a file: small enough for one step of the free plan. */
export const VERB_GROUPS = 256;

/** The group of a verb. «ponerse» is in the group of «poner», which may give its forms. */
export function verbGroup(verb: string): number {
  // FNV-1a.
  let hash = 0x811c9dc5;
  for (const char of withoutSe(verb))
    hash = Math.imul(hash ^ char.codePointAt(0)!, 0x01000193) >>> 0;
  return hash % VERB_GROUPS;
}

const folder = (language: string) => `verb-sources/${language}`;

export const verbGroupKey = (language: string, group: number) =>
  `${folder(language)}/${group}.json`;

/** When the files were written, in milliseconds: an older ready table is built again. */
export const verbBuiltKey = (language: string) => `${folder(language)}/built.txt`;

/** The credits and licences of the data, next to it. */
export const verbLicenceKey = (language: string) => `${folder(language)}/LICENSE.txt`;

/**
 * The credit of each source of the forms, in the words its licence asks for (ADR 0046). AGID asks
 * for no line on the screen: its notice is in the file of the licences only.
 */
export const VERB_CREDITS = {
  wiktionary:
    "Verb forms: Wiktionary contributors, https://en.wiktionary.org/, through kaikki.org. Licence CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/. We changed the data. No warranty.",
  freeling:
    "This app uses the Spanish dictionary of FreeLing, from the Spanish Resource Grammar (IULA, Universitat Pompeu Fabra). This resource and its use are covered by the Lesser General Public License For Linguistic Resources.",
  lefff:
    "This app uses Lefff, by Benoît Sagot (INRIA, Université Paris 7), through FreeLing. This resource and its use are covered by the Lesser General Public License For Linguistic Resources.",
  morphy:
    "Morphy, http://www.wolfganglezius.de/doku.php?id=cl:morphy, by Daniel Naber, http://www.danielnaber.de/morphologie, through FreeLing. Licence CC BY-SA 3.0, https://creativecommons.org/licenses/by-sa/3.0/. We changed the data. No warranty.",
  morphit:
    "Morph-it!, Copyright (C) 2004-2007 Marco Baroni and Eros Zanchetta, https://docs.sslmit.unibo.it/doku.php?id=resources:morph-it, through FreeLing. Licence CC BY-SA 3.0, https://creativecommons.org/licenses/by-sa/3.0/. We changed the data. No warranty.",
  unimorph:
    "UniMorph Turkish, https://github.com/unimorph/tur. Licence CC BY-SA 3.0, https://creativecommons.org/licenses/by-sa/3.0/. We changed the data. No warranty.",
  jmdict:
    "This site uses the JMdict/EDICT dictionary files. These files are the property of the Electronic Dictionary Research and Development Group, and are used in conformance with the Group's licence. JMdict: https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project. Licence: https://www.edrdg.org/edrdg/licence.html",
};
/** The source of a set of forms of the languages below, e.g. «wiktionary+lefff» (ADR 0046, 0052). */
export interface RowsEntry {
  /** The meanings of the entry, in the words of its source. */
  meanings: string[];
  source: string;
  /**
   * The forms by row. A table by person has its simple tenses only: the app makes the compound ones.
   * Japanese and Korean have the forms that the rules start from.
   */
  forms: Record<string, Cell[]>;
  /** The helper verbs of the past tenses, as Wiktionary names them. */
  aux?: string[];
}

/** The content of one group file of these languages. */
export type RowsGroup = Record<string, RowsEntry[]>;

/** The number of cells of each row that a table by person stores (ADR 0052). */
export const SIMPLE_ROWS: Record<"fr" | "de" | "it" | "pt" | "tr", Record<string, number>> = {
  fr: {
    gerund: 1,
    participle: 1,
    present: 6,
    imperfect: 6,
    future: 6,
    conditional: 6,
    subjunctivePresent: 6,
    imperative: 3,
  },
  de: { participle: 1, present: 6, preterite: 6, conditional: 6, imperative: 2 },
  it: {
    gerund: 1,
    participle: 1,
    present: 6,
    imperfect: 6,
    preterite: 6,
    future: 6,
    conditional: 6,
    subjunctivePresent: 6,
    subjunctiveImperfect: 6,
    imperative: 5,
  },
  pt: {
    gerund: 1,
    participle: 1,
    present: 6,
    preterite: 6,
    imperfect: 6,
    future: 6,
    conditional: 6,
    subjunctivePresent: 6,
    subjunctiveImperfect: 6,
    subjunctiveFuture: 6,
    imperative: 5,
  },
  tr: {
    present: 6,
    aorist: 6,
    preterite: 6,
    inferred: 6,
    future: 6,
    necessitative: 6,
    conditional: 6,
    imperative: 4,
  },
};
