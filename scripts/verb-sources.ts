// How the build command reads the sources of the Spanish verb forms (ADR 0046, 0047): the Wiktionary
// extract of kaikki.org is the main source, the FreeLing dictionary is the second one. Code only
// reads forms: no rule here and no model writes one.
import {
  type Cell,
  NO_FORM,
  type SourceEntry,
  VERB_ROWS,
  VERB_ROW_NAMES,
  type VerbCells,
  type VerbRow,
  emptyCells,
} from "../libs/formats/src/verbs.ts";

// --- Wiktionary ---------------------------------------------------------------------------------

/** The fields that we read of a line of the kaikki.org extract. */
export interface WiktionaryLine {
  word: string;
  pos: string;
  senses?: { glosses?: string[] }[];
  forms?: { form: string; tags?: string[]; source?: string }[];
}

interface FormRow {
  form: string;
  tags: ReadonlySet<string>;
}

/** The place of a form in a table. */
interface Place {
  row: VerbRow;
  index: number;
}

const PRONOUN_ENDINGS = ["te", "se", "nos", "os", "se"];
/** Meanings kept for one entry: enough for the Tutor to tell two entries apart. */
const MEANINGS_MOST = 8;

/** The place of a form of the main table; none for a form that the table does not show. */
function placeOf(tags: ReadonlySet<string>): Place | undefined {
  if (tags.has("vos-form") || tags.has("negative") || tags.has("imperfect-se")) return undefined;
  if (tags.size === 1 && tags.has("gerund")) return { row: "gerund", index: 0 };
  if (tags.has("participle"))
    return tags.has("masculine") && tags.has("singular")
      ? { row: "participle", index: 0 }
      : undefined;
  const person = tags.has("third-person")
    ? 2
    : tags.has("second-person") || tags.has("second-person-semantically")
      ? 1
      : tags.has("first-person")
        ? 0
        : undefined;
  if (person === undefined) return undefined;
  const plural = tags.has("plural");
  // tú, usted, nosotros, vosotros, ustedes: «usted» takes the form of the third person.
  if (tags.has("imperative")) {
    const index = plural ? [2, 3, 4][person] : [undefined, 0, 1][person];
    return index === undefined ? undefined : { row: "imperative", index };
  }
  const row: VerbRow | undefined = tags.has("conditional")
    ? "conditional"
    : tags.has("subjunctive")
      ? tags.has("present")
        ? "subjunctivePresent"
        : tags.has("imperfect")
          ? "subjunctiveImperfect"
          : undefined
      : tags.has("imperfect")
        ? "imperfect"
        : tags.has("preterite")
          ? "preterite"
          : tags.has("future")
            ? "future"
            : tags.has("present")
              ? "present"
              : undefined;
  return row && { row, index: person + (plural ? 3 : 0) };
}

/** The form of the first of the rows that exists, `NO_FORM` when the rows say there is none. */
function firstForm(rows: readonly FormRow[], ending?: string): Cell {
  const found = rows.find((r) => r.form !== NO_FORM && (!ending || r.form.endsWith(ending)));
  if (found) return found.form;
  return rows.some((r) => r.form === NO_FORM) ? NO_FORM : null;
}

/** The forms that carry the reflexive pronoun at their end, from the table of joined forms. */
function joinedForms(rows: readonly FormRow[]): NonNullable<SourceEntry["joined"]> {
  const having = (...tags: string[]) => rows.filter((r) => tags.every((t) => r.tags.has(t)));
  const without = (tag: string, list: FormRow[]) => list.filter((r) => !r.tags.has(tag));
  const imperative = [
    having("imperative", "with-tú", "object-second-person", "object-singular"),
    without("plural", having("imperative", "formal", "object-third-person", "object-singular")),
    having("imperative", "first-person", "object-first-person", "object-plural"),
    having("imperative", "informal", "plural", "object-second-person", "object-plural"),
    having("imperative", "formal", "plural", "object-third-person", "object-plural"),
  ];
  return {
    gerund: [firstForm(having("gerund", "object-third-person"), "se")],
    imperative: imperative.map((list, i) => firstForm(list, PRONOUN_ENDINGS[i])),
  };
}

function mainCells(rows: readonly FormRow[]): VerbCells {
  const cells = emptyCells();
  for (const { form, tags } of rows) {
    const place = placeOf(tags);
    // The first form of a cell is the one the table shows.
    if (place) cells[place.row][place.index] ??= form;
  }
  return cells;
}

/**
 * The sets of forms of one line, each with the infinitive of its table. A line holds one or more
 * conjugations: the table of the verb, its joined forms and the table of the verb with «se».
 */
export function wiktionaryTables(line: WiktionaryLine): { verb: string; entry: SourceEntry }[] {
  if (line.pos !== "verb") return [];
  const sections: FormRow[][] = [];
  for (const { form, tags = [], source } of line.forms ?? []) {
    if (source !== "conjugation" || tags.includes("table-tags")) continue;
    if (tags.includes("inflection-template") || !sections.length) sections.push([]);
    if (!tags.includes("inflection-template") && !tags.includes("class"))
      sections.at(-1)!.push({ form, tags: new Set(tags) });
  }
  const meanings = [...new Set((line.senses ?? []).flatMap((s) => s.glosses?.slice(0, 1) ?? []))];
  const tables = new Map<string, SourceEntry>();
  let last: SourceEntry | undefined;
  for (const rows of sections) {
    if (rows[0]?.tags.has("combined-form")) {
      if (last) last.joined ??= joinedForms(rows);
      continue;
    }
    const verb = rows.find((r) => r.tags.size === 1 && r.tags.has("infinitive"))?.form;
    // Only the first table of a verb: a later one is a rarer use of it.
    last = undefined;
    if (!verb || tables.has(verb)) continue;
    last = {
      meanings: meanings.slice(0, MEANINGS_MOST),
      source: "wiktionary",
      cells: mainCells(rows),
    };
    tables.set(verb, last);
  }
  return [...tables].map(([verb, entry]) => ({ verb, entry }));
}

/** Adds the sets of a line. A set with the same forms as a known one adds only its meanings. */
export function addTables(all: Map<string, SourceEntry[]>, line: WiktionaryLine): void {
  for (const { verb, entry } of wiktionaryTables(line)) {
    const entries = all.get(verb) ?? [];
    all.set(verb, entries);
    const same = entries.find((e) => JSON.stringify(e.cells) === JSON.stringify(entry.cells));
    if (same)
      same.meanings = [...new Set([...same.meanings, ...entry.meanings])].slice(0, MEANINGS_MOST);
    else entries.push(entry);
  }
}

// --- FreeLing -----------------------------------------------------------------------------------

/** The forms of one verb of FreeLing: every form of each cell, by «row index». */
export type FreelingVerb = Map<string, string[]>;

// The mood and tense of a tag such as `VMIP1S0`, and the two forms with no person.
const FREELING_ROWS: Record<string, VerbRow> = {
  IP: "present",
  IS: "preterite",
  II: "imperfect",
  IF: "future",
  IC: "conditional",
  SP: "subjunctivePresent",
  SI: "subjunctiveImperfect",
  M0: "imperative",
  MP: "imperative",
};

function freelingPlace(tag: string): Place | undefined {
  const [, , mood, tense, person, number, gender] = tag;
  if (mood === "G") return { row: "gerund", index: 0 };
  if (mood === "P")
    return number === "S" && gender === "M" ? { row: "participle", index: 0 } : undefined;
  const row = FREELING_ROWS[`${mood}${tense}`];
  if (!row) return undefined;
  const at = Number(person) - 1 + (number === "P" ? 3 : 0);
  if (row !== "imperative") return at >= 0 && at < VERB_ROWS[row] ? { row, index: at } : undefined;
  // tú, usted, nosotros, vosotros, ustedes.
  const index = ["2S", "3S", "1P", "2P", "3P"].indexOf(`${person}${number}`);
  return index < 0 ? undefined : { row, index };
}

/** Adds the lines «form lemma tag» of a verb file of the dictionary. */
export function addFreelingLines(all: Map<string, FreelingVerb>, text: string): void {
  for (const line of text.split("\n")) {
    const [form, lemma, tag] = line.trim().split(" ");
    if (!form || !lemma || !tag?.startsWith("V")) continue;
    const place = freelingPlace(tag);
    if (!place) continue;
    const verb = all.get(lemma) ?? new Map<string, string[]>();
    all.set(lemma, verb);
    const key = `${place.row} ${place.index}`;
    verb.set(key, [...(verb.get(key) ?? []), form]);
  }
}

/** The fixed pick between two forms of a cell: «-ra» of the subjunctive, then the alphabet. */
function pickForm(forms: readonly string[], row: VerbRow): string {
  const ra =
    row === "subjunctiveImperfect" ? forms.filter((f) => /(?:ra|ras|ramos|rais|ran)$/.test(f)) : [];
  return [...(ra.length ? ra : forms)].sort()[0]!;
}

// --- The two sources together -------------------------------------------------------------------

/** A wrong form of the main source, put right by a developer. */
export interface Correction {
  verb: string;
  row: VerbRow;
  index: number;
  wrong: string;
  right: string;
}

/**
 * The sets of forms of each verb. The main source wins. A cell that it lacks takes the form of
 * FreeLing, and so does a verb that it lacks. `report` lists where the two disagree.
 */
export function mergeSources(
  wiktionary: Map<string, SourceEntry[]>,
  freeling: Map<string, FreelingVerb>,
  corrections: readonly Correction[] = [],
): { verbs: Map<string, SourceEntry[]>; report: string[] } {
  const report: string[] = [];
  const verbs = new Map<string, SourceEntry[]>();
  for (const [verb, entries] of wiktionary) {
    const second = freeling.get(verb);
    for (const entry of entries) {
      for (const c of corrections)
        if (c.verb === verb && entry.cells[c.row][c.index] === c.wrong)
          entry.cells[c.row][c.index] = c.right;
      if (!second) continue;
      for (const row of VERB_ROW_NAMES)
        entry.cells[row].forEach((form, index) => {
          const others = second.get(`${row} ${index}`);
          if (!others) return;
          if (form === null) {
            entry.cells[row][index] = pickForm(others, row);
            entry.source = "wiktionary+freeling";
          } else if (!others.includes(form)) {
            report.push(`${verb}\t${row}\t${index}\t${form}\t${others.join(" ")}`);
          }
        });
    }
    verbs.set(verb, entries);
  }
  for (const [verb, second] of freeling) {
    if (verbs.has(verb)) continue;
    const cells = emptyCells();
    for (const row of VERB_ROW_NAMES)
      cells[row] = cells[row].map((_, index) => {
        const forms = second.get(`${row} ${index}`);
        return forms ? pickForm(forms, row) : null;
      });
    verbs.set(verb, [{ meanings: [], source: "freeling", cells }]);
  }
  return { verbs, report };
}
