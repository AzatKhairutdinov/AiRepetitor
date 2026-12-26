// The stored forms of verbs (ADR 0050, 0051). The build command (`scripts/build-verbs.ts`) writes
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

/** The forms of an English verb besides the base form, which is the verb itself (ADR 0050, 0055). */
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
 * The credit of each source of the forms, in the words its licence asks for (ADR 0050). AGID asks
 * for no line on the screen: its notice is in the file of the licences only.
 */
export const VERB_CREDITS = {
  wiktionary:
    "Verb forms: Wiktionary contributors, https://en.wiktionary.org/, through kaikki.org. Licence CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/. We changed the data. No warranty.",
  freeling:
    "This app uses the Spanish dictionary of FreeLing, from the Spanish Resource Grammar (IULA, Universitat Pompeu Fabra). This resource and its use are covered by the Lesser General Public License For Linguistic Resources.",
  srlex:
    "Verb forms: Nikola Ljubešić, Inflectional lexicon srLex 1.3, http://hdl.handle.net/11356/1233. Licence CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/. We changed the data. No warranty.",
  lefff:
    "This app uses Lefff, by Benoît Sagot (INRIA, Université Paris 7), through FreeLing. This resource and its use are covered by the Lesser General Public License For Linguistic Resources.",
  morphy:
    "Morphy, http://www.wolfganglezius.de/doku.php?id=cl:morphy, by Daniel Naber, http://www.danielnaber.de/morphologie, through FreeLing. Licence CC BY-SA 3.0, https://creativecommons.org/licenses/by-sa/3.0/. We changed the data. No warranty.",
};

/** One set of forms of a French or German verb (ADR 0050, 0056). */
export interface RowsEntry {
  /** The meanings of the entry, in the words of its source. */
  meanings: string[];
  /** Where the forms come from, e.g. «wiktionary+lefff». */
  source: string;
  /** The forms of the simple tenses by row: the app makes the compound ones. */
  forms: Record<string, Cell[]>;
  /** The helper verbs of the past tenses, as Wiktionary names them. */
  aux?: string[];
  /** The cells where the two sources give different forms, with the forms of both. */
  differs?: { row: string; index: number; forms: string[] }[];
}

/** The content of one group file of these languages. */
export type RowsGroup = Record<string, RowsEntry[]>;

/** The number of cells of each row that a table by person stores (ADR 0056). */
export const SIMPLE_ROWS: Record<"fr" | "de", Record<string, number>> = {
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
};

// --- Serbian ------------------------------------------------------------------------------------

/** The rows of a stored Serbian verb and the number of cells of each. */
export const SERBIAN_ROWS = {
  // ja, ti, on/ona, mi, vi, oni/one.
  present: 6,
  // The past participle: «radio», «radila», «radili», «radile».
  participle: 4,
  // In one word, such as «radiću». A rule makes the future that is two words.
  future: 6,
  // ti, mi, vi.
  imperative: 3,
} as const;

export type SerbianRow = keyof typeof SERBIAN_ROWS;

export type SerbianCells = Record<SerbianRow, Cell[]>;

/** One set of forms of a Serbian verb, in Latin letters. */
export interface SerbianEntry {
  /** The meanings of the entry, in the words of Wiktionary. None for a verb of srLex only. */
  meanings: string[];
  source: "srlex" | "wiktionary" | "srlex+wiktionary";
  /** The verb of the other aspect, when Wiktionary names one. */
  pair?: string;
  cells: SerbianCells;
}

export type SerbianGroup = Record<string, SerbianEntry[]>;

export const emptySerbianCells = (): SerbianCells =>
  Object.fromEntries(
    Object.entries(SERBIAN_ROWS).map(([row, length]) => [row, Array<Cell>(length).fill(null)]),
  ) as SerbianCells;

/** «smejati se» takes the forms of «smejati». Another verb comes back as it is. */
export const withoutSerbianSe = (verb: string) => verb.replace(/ se$/, "");
