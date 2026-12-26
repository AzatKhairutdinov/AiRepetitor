// The table of a Serbian verb from its stored sets of forms and fixed rules (ADR 0046, 0053). No
// model writes a form. The rules make Perfekat and Potencijal with both genders, the future in two
// words and the pronoun «se». All forms are in Latin letters: the screen changes the script.
import { cyrillicToLatin } from "@airepetitor/formats/serbian";
import {
  type Cell,
  NO_FORM,
  type SerbianCells,
  type SerbianEntry,
  type SerbianGroup,
  withoutSerbianSe,
} from "@airepetitor/formats/verbs";

import { regularCells, regularFuture } from "./serbianPattern.ts";
import { isIrregular, unknownCells } from "./spanishTable.ts";

const PERSONS = ["ja", "ti", "on / ona", "mi", "vi", "oni / one"];
const BE_PRESENT = ["sam", "si", "je", "smo", "ste", "su"];
const BE_CONDITIONAL = ["bih", "bi", "bi", "bismo", "biste", "bi"];

/** The rows of the table with the name of each and of its cells, in the order of the screen. */
export const SERBIAN_TABLE_ROWS = {
  present: { name: "Prezent", cells: PERSONS },
  perfect: { name: "Perfekat", cells: PERSONS },
  future: { name: "Futur", cells: PERSONS },
  conditional: { name: "Potencijal", cells: PERSONS },
  imperative: { name: "Imperativ", cells: ["ti", "mi", "vi"] },
};

export type SerbianTableRow = keyof typeof SERBIAN_TABLE_ROWS;

/** The forms by row; a form of Perfekat and Potencijal has both genders: «radio/radila sam». */
export type SerbianTable = Record<SerbianTableRow, Cell[]>;

/** The forms of the three verbs that the sources give in a mixed way (ADR 0046). */
const FIXED: Record<string, SerbianCells> = {
  biti: {
    present: ["sam", "si", "je", "smo", "ste", "su"],
    participle: ["bio", "bila", "bili", "bile"],
    future: ["biću", "bićeš", "biće", "bićemo", "bićete", "biće"],
    imperative: ["budi", "budimo", "budite"],
  },
  hteti: {
    present: ["hoću", "hoćeš", "hoće", "hoćemo", "hoćete", "hoće"],
    participle: ["hteo", "htela", "hteli", "htele"],
    future: ["hteću", "htećeš", "hteće", "htećemo", "htećete", "hteće"],
    imperative: ["htedni", "htednimo", "htednite"],
  },
  moći: {
    present: ["mogu", "možeš", "može", "možemo", "možete", "mogu"],
    participle: ["mogao", "mogla", "mogli", "mogle"],
    future: regularFuture("moći"),
    imperative: [NO_FORM, NO_FORM, NO_FORM],
  },
};

/** «biti» is two verbs, and only «to be» has the fixed forms: not «bijem», which is «to beat». */
const fixedCells = (verb: string, cells: SerbianCells) =>
  Object.hasOwn(FIXED, verb) && cells.present[0] !== "bijem" ? FIXED[verb]! : cells;

/** The table of one set of cells of the verb without «se». */
function tableOf(verb: string, cells: SerbianCells, reflexive: boolean): SerbianTable {
  const se = reflexive ? " se" : "";
  const withSe = (form: Cell) => (form === null || form === NO_FORM ? form : `${form}${se}`);
  const [man, woman, men, women] = cells.participle;
  // The past participle of both genders and the form of «biti».
  const compound = (auxiliaries: readonly string[]) =>
    auxiliaries.map((auxiliary, i) => {
      const [male, female] = i < 3 ? [man, woman] : [men, women];
      if (!male || !female) return null;
      // «se» takes the place of «je»: «smejao se».
      const helper = reflexive && auxiliary === "je" ? "se" : `${auxiliary}${se}`;
      return `${male}/${female} ${helper}`;
    });
  // A verb on «-ći» has the future in two words, whatever the sources give.
  const future = verb.endsWith("ći")
    ? regularFuture(verb)
    : cells.future.map((form, i) => form ?? regularFuture(verb)[i]!);
  return {
    present: cells.present.map(withSe),
    perfect: compound(BE_PRESENT),
    future: future.map(withSe),
    conditional: compound(BE_CONDITIONAL),
    imperative: cells.imperative.map(withSe),
  };
}

/** The verb in Latin letters without «se», and whether it has «se». */
function parts(verb: string) {
  const latin = cyrillicToLatin(verb);
  const base = withoutSerbianSe(latin);
  return { base, reflexive: base !== latin };
}

/** The name of the verb in the group files. */
export const serbianBase = (verb: string) => parts(verb).base;

/** The table a verb has when it follows the rule of its ending. */
export function serbianRegularTable(verb: string, table: Partial<SerbianTable>): SerbianTable {
  const { base, reflexive } = parts(verb);
  const ja = withoutSerbianSe(table.present?.[0] ?? "");
  return tableOf(base, regularCells(base, ja), reflexive);
}

/**
 * The «я» form that «Словарь» shows for a verb with this table, as its window has it: «ja idem»,
 * «smejem se». None for a regular form of a verb with no «se»: there is nothing to learn by heart.
 */
export function serbianFirstPersonForm(verb: string, table: Partial<SerbianTable>) {
  const ja = table.present?.[0];
  if (!ja || ja === NO_FORM) return undefined;
  const irregular = isIrregular(serbianRegularTable(verb, table), "present", 0, ja);
  if (parts(verb).reflexive) return { form: ja, irregular };
  return irregular ? { form: `ja ${ja}`, irregular } : undefined;
}

/**
 * The words of the forms of a row that a sentence can have. A form of Perfekat or Potencijal is one
 * of the two participles: its helper stands anywhere in the sentence, as «Juče sam radila».
 */
export function serbianExampleForms(table: Partial<SerbianTable>, row: SerbianTableRow) {
  return (table[row] ?? []).flatMap((form) => {
    if (form === null || form === NO_FORM) return [];
    const [first] = withoutSerbianSe(form).split(" ");
    return first!.split("/");
  });
}

/** One set of forms of a verb. */
export interface SerbianSet {
  meanings: string[];
  source: SerbianEntry["source"] | "rule";
  table: SerbianTable;
  /** The verb of the other aspect, when the sources name it. */
  pair?: string;
  /** The names of the forms that are not known; empty for a full table. */
  missing: string;
}

/**
 * The sets of forms of a verb, from the group file that holds it. A verb with «se» takes the forms
 * of the verb without it. A verb on «-irati» that the sources lack takes the forms of the rule.
 */
export function serbianSets(verb: string, group: SerbianGroup): SerbianSet[] {
  const { base, reflexive } = parts(verb);
  const stored = Object.hasOwn(group, base) ? group[base]! : [];
  const entries =
    stored.length || !base.endsWith("irati")
      ? stored
      : [{ meanings: [], source: "rule" as const, cells: regularCells(base), pair: undefined }];
  return entries.map(({ meanings, source, pair, cells }) => {
    const table = tableOf(base, fixedCells(base, cells), reflexive);
    return {
      meanings,
      source,
      table,
      ...(pair ? { pair: reflexive ? `${pair} se` : pair } : {}),
      missing: unknownCells(table, SERBIAN_TABLE_ROWS),
    };
  });
}
