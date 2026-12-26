// The table of a Spanish verb from its stored sets of forms and fixed rules (ADR 0046, 0047). No
// model writes a form. The rules make the two tenses with «haber» and add the pronouns of a verb
// with «se». A table is full only when each form that exists is there.
import {
  type Cell,
  NO_FORM,
  type SourceEntry,
  VERB_ROWS,
  type VerbCells,
  type VerbGroup,
  withoutSe,
} from "@airepetitor/formats/verbs";

import { regularForms } from "./spanishPattern.ts";

const PERSONS = ["yo", "tú", "él/ella", "nosotros", "vosotros", "ellos/ellas"];
const PRONOUNS = ["me", "te", "se", "nos", "os", "se"];
const HABER_PRESENT = ["he", "has", "ha", "hemos", "habéis", "han"];
const HABER_IMPERFECT = ["había", "habías", "había", "habíamos", "habíais", "habían"];

/** The rows of the table with the name of each and of its cells, in the order of the screen. */
export const TABLE_ROWS = {
  gerund: { name: "Gerundio", cells: [] },
  participle: { name: "Participio", cells: [] },
  present: { name: "Presente", cells: PERSONS },
  perfect: { name: "Pretérito perfecto", cells: PERSONS },
  preterite: { name: "Pretérito indefinido", cells: PERSONS },
  imperfect: { name: "Pretérito imperfecto", cells: PERSONS },
  pluperfect: { name: "Pluscuamperfecto", cells: PERSONS },
  future: { name: "Futuro", cells: PERSONS },
  conditional: { name: "Condicional", cells: PERSONS },
  subjunctivePresent: { name: "Subjuntivo presente", cells: PERSONS },
  subjunctiveImperfect: { name: "Subjuntivo imperfecto", cells: PERSONS },
  imperative: { name: "Imperativo", cells: ["tú", "usted", "nosotros", "vosotros", "ustedes"] },
};

export type TableRow = keyof typeof TABLE_ROWS;

/** The forms by row; `NO_FORM` for a form that does not exist, null for one that is not known. */
export type VerbTable = Record<TableRow, Cell[]>;

/** One set of forms of a verb. */
export interface VerbSet {
  meanings: string[];
  source: SourceEntry["source"];
  table: VerbTable;
  /** The names of the forms that are not known; empty for a full table. */
  missing: string;
}

/** The cells with the reflexive pronoun: before a form with a person, at the end of the others. */
function reflexive({ cells, joined }: Pick<SourceEntry, "cells" | "joined">): VerbCells {
  const before = (forms: Cell[]) =>
    forms.map((form, i) => (form === null || form === NO_FORM ? form : `${PRONOUNS[i]} ${form}`));
  return {
    gerund: joined?.gerund ?? [null],
    participle: cells.participle,
    present: before(cells.present),
    preterite: before(cells.preterite),
    imperfect: before(cells.imperfect),
    future: before(cells.future),
    conditional: before(cells.conditional),
    subjunctivePresent: before(cells.subjunctivePresent),
    subjunctiveImperfect: before(cells.subjunctiveImperfect),
    imperative: joined?.imperative ?? Array<Cell>(VERB_ROWS.imperative).fill(null),
  };
}

/** The table of one set of cells, with the two tenses that «haber» and the participle make. */
function tableOf(cells: VerbCells, pronominal: boolean): VerbTable {
  const participle = cells.participle[0]!;
  // A person that the verb has no simple form of, as «yo» of «llover», has no compound one.
  const compound = (haber: readonly string[]) =>
    haber.map((auxiliary, i) => {
      if (cells.present[i] === NO_FORM && cells.imperfect[i] === NO_FORM) return NO_FORM;
      if (participle === null || participle === NO_FORM) return participle;
      return [...(pronominal ? [PRONOUNS[i]] : []), auxiliary, participle].join(" ");
    });
  return { ...cells, perfect: compound(HABER_PRESENT), pluperfect: compound(HABER_IMPERFECT) };
}

/** The table a verb has when it follows the rule of its ending; none for a word of another ending. */
export function regularTable(verb: string): VerbTable | undefined {
  const base = withoutSe(verb);
  const model = regularForms(base);
  if (!model) return undefined;
  const pronominal = base !== verb;
  return tableOf(pronominal ? reflexive(model) : model.cells, pronominal);
}

/** Whether a form does not follow the rule. False for a verb with no regular model. */
export const isIrregular = (
  regular: Partial<Record<string, readonly Cell[]>> | undefined,
  row: string,
  i: number,
  form: Cell,
) => regular !== undefined && regular[row]?.[i] !== form;

/**
 * The «я» form that «Словарь» shows for a verb with this table, as its window has it: «yo conduzco»,
 * «me pongo». None for a regular form of a verb with no «se»: there is nothing to learn by heart.
 */
export function firstPersonForm(verb: string, table: VerbTable) {
  const yo = table.present[0]!;
  if (yo === NO_FORM) return undefined;
  const irregular = isIrregular(regularTable(verb), "present", 0, yo);
  if (withoutSe(verb) !== verb) return { form: yo, irregular };
  return irregular ? { form: `yo ${yo}`, irregular } : undefined;
}

/** The names of the unknown cells: the row alone when it has no form at all. */
export function unknownCells(
  table: Partial<VerbTable>,
  rows: Partial<Record<TableRow, { name: string; cells: readonly string[] }>>,
): string {
  return Object.entries(rows)
    .flatMap(([row, { name, cells }]) => {
      const forms = table[row as TableRow]!;
      const unknown = forms.flatMap((form, i) => (form === null ? [cells[i]] : []));
      if (!unknown.length) return [];
      return [unknown.length === forms.length ? name : `${name} (${unknown.join(", ")})`];
    })
    .join("; ");
}

/**
 * The sets of forms of a verb, from the group file that holds it. A verb with «se» that has no table
 * of its own in the sources takes the forms of the verb without it. Sets with the same forms are one.
 */
export function spanishSets(verb: string, group: VerbGroup): VerbSet[] {
  const base = withoutSe(verb);
  const pronominal = base !== verb;
  const own = Object.hasOwn(group, verb) ? group[verb]! : [];
  const entries = own.length
    ? own
    : pronominal && Object.hasOwn(group, base)
      ? group[base]!.map((entry) => ({ ...entry, cells: reflexive(entry) }))
      : [];
  const sets = new Map<string, VerbSet>();
  for (const entry of entries) {
    const table = tableOf(entry.cells, pronominal);
    const forms = JSON.stringify(table);
    const known = sets.get(forms);
    if (known) known.meanings = [...new Set([...known.meanings, ...entry.meanings])];
    else
      sets.set(forms, {
        meanings: entry.meanings,
        source: entry.source,
        table,
        missing: unknownCells(table, TABLE_ROWS),
      });
  }
  return [...sets.values()];
}
