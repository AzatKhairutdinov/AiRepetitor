// How the build command reads the sources of the Serbian verb forms (ADR 0046, 0053): srLex is the
// main source; the Wiktionary extract of kaikki.org gives the meanings, the verb of the other aspect
// and the verbs that srLex lacks. Code only reads and picks forms: no model writes one.
import {
  type Cell,
  SERBIAN_ROWS,
  type SerbianCells,
  type SerbianEntry,
  type SerbianRow,
  emptySerbianCells,
} from "../libs/formats/src/verbs.ts";
import type { Correction } from "./verb-sources.ts";

const ROWS = Object.keys(SERBIAN_ROWS) as SerbianRow[];

/** A wrong form of srLex and the right one, checked by the developer. */
export type SerbianCorrection = Omit<Correction, "row"> & { row: SerbianRow };

// --- srLex --------------------------------------------------------------------------------------

/** The forms of each cell of a verb with the count of each in the texts of srLex. */
export type SrlexVerb = Record<SerbianRow, Map<string, number>[]>;

/** The row and the cell of a tag such as `Vmr3s` or `Vmp-sf`; none for a form we do not show. */
function cellOf(tag: string): [SerbianRow, number] | undefined {
  const [verb, , form, person, number, gender] = tag;
  if (verb !== "V") return undefined;
  if (form === "r" || form === "f")
    return [form === "r" ? "present" : "future", (number === "p" ? 3 : 0) + Number(person) - 1];
  if (form === "m") {
    const index = ["2s", "1p", "2p"].indexOf(`${person}${number}`);
    return index < 0 ? undefined : ["imperative", index];
  }
  if (form !== "p") return undefined;
  const index = ["sm", "sf", "pm", "pf"].indexOf(`${number}${gender}`);
  return index < 0 ? undefined : ["participle", index];
}

/** Adds one line of srLex: form, base form, tag, features, part of speech, features, count. */
export function addSrlexLine(verbs: Map<string, SrlexVerb>, line: string): void {
  const [form, lemma, tag, , , , count] = line.split("\t");
  const cell = cellOf(tag ?? "");
  if (!cell) return;
  let verb = verbs.get(lemma!);
  if (!verb) {
    verb = Object.fromEntries(
      ROWS.map((row) => [row, Array.from({ length: SERBIAN_ROWS[row] }, () => new Map())]),
    ) as SrlexVerb;
    verbs.set(lemma!, verb);
  }
  const forms = verb[cell[0]][cell[1]]!;
  forms.set(form!, (forms.get(form!) ?? 0) + Number(count));
}

/**
 * The Ekavian forms of a cell: a form with «je» or «ije» goes when the cell has it with «e», and a
 * past participle on «-io» goes when the cell has it with «-eo».
 */
function ekavian(forms: readonly string[], row: SerbianRow): string[] {
  return forms.filter(
    (form) =>
      !["ije", "je"].some((ije) => form.includes(ije) && forms.includes(form.replace(ije, "e"))) &&
      !(row === "participle" && form.endsWith("io") && forms.includes(`${form.slice(0, -2)}eo`)),
  );
}

/** The imperative of a verb on «-eti» that srLex gives in Ijekavian only: «uspij» is «uspej». */
const ekavianImperative = (verb: string, form: string) =>
  verb.endsWith("eti") ? form.replace(/ij(?=(mo|te)?$)/, "ej") : form;

// --- Wiktionary ---------------------------------------------------------------------------------

interface Linked {
  word: string;
  tags?: string[];
}

/** The fields that we read of a line of the kaikki.org extract. */
export interface SerbianLine {
  word: string;
  pos: string;
  head_templates?: { args?: Record<string, string> }[];
  senses?: {
    glosses?: string[];
    /** The word whose form this sense names. */
    form_of?: { word: string }[];
    related?: Linked[];
    synonyms?: Linked[];
  }[];
  related?: Linked[];
  synonyms?: Linked[];
  forms?: { form: string; tags?: string[]; source?: string }[];
}

/** One entry of Wiktionary: one verb with one meaning group. */
export interface SerbianWord {
  meanings: string[];
  /** The verbs of the other aspect that the entry names, those of its head first. */
  partners: string[];
  /**
   * Each form of the table of the entry, with no stress mark. It holds no aorist, imperfect or
   * passive participle: we show none, and they look like forms of another verb.
   */
  forms: ReadonlySet<string>;
  /** The forms by cell, for a verb that srLex lacks. */
  cells: SerbianCells;
}

const WORD = /^[a-zčćžšđ]+$/;
/** Meanings kept for one entry: enough for the Tutor to tell two entries apart. */
const MEANINGS_MOST = 8;

/** A word with no mark of stress or length: «ráditi» is «raditi», and «ć» stays. */
const unaccented = (text: string) =>
  text
    .normalize("NFD")
    .replace(/([aeiouAEIOUr])[̀́̄̏̑]+/g, "$1")
    .normalize("NFC");

/** The verbs of the other aspect, from the head of the entry and from its related words. */
function partnersOf(line: SerbianLine): string[] {
  const args = line.head_templates?.[0]?.args ?? {};
  const aspect = args["2"] ?? "";
  const both = aspect.includes("impf") === /(?<!im)pf/.test(aspect);
  const other = both ? ["impf", "pf"] : aspect.includes("impf") ? ["pf"] : ["impf"];
  const tags: string[] = other.map((name) => (name === "pf" ? "perfective" : "imperfective"));
  const linked = [line, ...(line.senses ?? [])].flatMap((part) => [
    ...(part.related ?? []),
    ...(part.synonyms ?? []),
  ]);
  return [
    ...other.map((name) => args[name] ?? ""),
    ...linked.filter((l) => l.tags?.some((tag) => tags.includes(tag))).map((l) => l.word),
  ]
    .map(unaccented)
    .filter((word) => WORD.test(word) && word !== line.word);
}

/** The forms of the table of an entry by cell, and the set of all of them. */
function tableOf(line: SerbianLine) {
  const forms = new Set<string>();
  const present: string[][] = [[], [], [], []];
  const future: string[][] = [[], [], [], []];
  const imperative: string[][] = [[], []];
  const participle: Cell[] = [null, null, null, null];
  for (const { form, tags: list = [], source } of line.forms ?? []) {
    if (source !== "conjugation") continue;
    const tags = new Set(list);
    if (tags.has("table-tags") || tags.has("inflection-template")) continue;
    const text = unaccented(form);
    const words = text.split(" ");
    const plural = tags.has("plural");
    const third = tags.has("third-person");
    // ja and ti; on; mi and vi; oni.
    const group = (plural ? 2 : 0) + (third ? 1 : 0);
    // A participle with its gender: «radio m». The passive one comes after the past one.
    const gender = words.length === 2 ? ["m", "f"].indexOf(words[1]!) : -1;
    if (tags.has("error-unrecognized-form") && gender >= 0) {
      const index = (plural ? 2 : 0) + gender;
      // The passive participle, such as «uspete», has other endings.
      if (words[0]!.endsWith(["o", "la", "li", "le"][index]!)) {
        participle[index] ??= words[0]!;
        forms.add(words[0]!);
      }
      continue;
    }
    // «uspe» is the aorist of «uspeti», «to climb», and the present of «uspeti», «to succeed».
    if (tags.has("aorist") || tags.has("imperfect")) continue;
    if (tags.has("perfect")) forms.add(words[0]!);
    if (words.length > 1 || text === "-") continue;
    forms.add(text);
    if (tags.has("imperative")) {
      if (!third) imperative[plural ? 1 : 0]!.push(text);
    } else if (tags.has("future-i")) future[group]!.push(text);
    else if (
      tags.has("present") &&
      !["emphatic", "past", "conditional", "participle"].some((tag) => tags.has(tag))
    )
      present[group]!.push(text);
  }
  const persons = ([first, third, firstPlural, thirdPlural]: string[][]) => [
    first![0] ?? null,
    first![1] ?? null,
    third![0] ?? null,
    firstPlural![0] ?? null,
    firstPlural![1] ?? null,
    thirdPlural![0] ?? null,
  ];
  const cells: SerbianCells = {
    present: persons(present),
    participle,
    future: persons(future),
    imperative: [imperative[0]![0] ?? null, imperative[1]![0] ?? null, imperative[1]![1] ?? null],
  };
  return { forms, cells };
}

/** Adds the entry of a line, when the line is a verb in Latin letters. */
export function addSerbianEntry(words: Map<string, SerbianWord[]>, line: SerbianLine): void {
  if (line.pos !== "verb" || !WORD.test(line.word)) return;
  const meanings = (line.senses ?? []).flatMap((s) => s.glosses ?? []).slice(0, MEANINGS_MOST);
  const partners = partnersOf(line);
  const table = tableOf(line);
  // A line with no table that only names a form of another verb is no verb, such as «smeti», the
  // imperative of «smesti»: its set would take the forms that the verb «smeti» leaves, as «smiju».
  if (!table.forms.size && line.senses?.length && line.senses.every((s) => s.form_of)) return;
  const entry = { meanings, partners, ...table };
  words.set(line.word, [...(words.get(line.word) ?? []), entry]);
}

// --- The two together ---------------------------------------------------------------------------

/**
 * The Ekavian and Serbian spellings that a verb can have: «prenijeti» is «preneti», «stjecati» is
 * «sticati», «prihvaćati» is «prihvatati» and «dobivati» is «dobijati».
 */
const serbianSpellings = (verb: string) =>
  [
    verb.replace(/ije|je/, "e"),
    verb.replace(/ije|je/, "i"),
    verb.replace("bilje", "bele"),
    verb.replace(/ćati$/, "tati"),
    verb.replace(/bivati$/, "bijati"),
  ].filter((spelling) => spelling !== verb);

/** A spelling that only an Ijekavian verb has. */
const IJEKAVIAN = /ije|bilje/;

/**
 * The partner of an entry: the first verb that it names, in its Ekavian Serbian spelling when
 * Wiktionary names that too, as a partner or as a verb. A rule writes no partner of its own, so a
 * verb whose partner is only Ijekavian has none.
 */
function pairOf({ partners: [first] }: SerbianWord, named: ReadonlySet<string>) {
  if (!first) return undefined;
  const serbian = serbianSpellings(first).find((spelling) => named.has(spelling));
  return serbian ?? (IJEKAVIAN.test(first) ? undefined : first);
}

/**
 * The form of one cell for one entry of Wiktionary: the form that Wiktionary also has; with both or
 * neither of them, the one of the higher count. A form that only another entry has belongs to the
 * other meaning, so this entry keeps its own one, as «stajati», which means «stop» and «stand».
 */
function pick(
  counts: ReadonlyMap<string, number>,
  row: SerbianRow,
  i: number,
  word: SerbianWord | undefined,
  others: readonly SerbianWord[],
) {
  const forms = ekavian([...counts.keys()], row);
  const known = forms.filter((form) => word?.forms.has(form));
  const free = forms.filter((form) => !others.some((o) => o.forms.has(form)));
  const own = word?.cells[row][i];
  if (!known.length && !free.length && own) return own;
  const best = known.length ? known : free.length ? free : forms;
  return best.toSorted((a, b) => counts.get(b)! - counts.get(a)!)[0];
}

const hasPresent = (cells: { present: readonly unknown[] }) =>
  cells.present.some((cell) => (cell instanceof Map ? cell.size > 0 : cell !== null));

/** One set for the entries with the same forms and the same partner. */
function unique(entries: readonly SerbianEntry[]): SerbianEntry[] {
  const sets = new Map<string, SerbianEntry>();
  for (const entry of entries) {
    const key = JSON.stringify([entry.cells, entry.pair]);
    const known = sets.get(key);
    if (known) known.meanings = [...new Set([...known.meanings, ...entry.meanings])];
    else sets.set(key, entry);
  }
  return [...sets.values()];
}

/**
 * The sets of forms of each verb of the two sources, and the report of the forms of srLex that
 * Wiktionary has not. A wrong form of srLex is corrected in a list in the repository.
 */
export function mergeSerbian(
  srlex: ReadonlyMap<string, SrlexVerb>,
  words: ReadonlyMap<string, readonly SerbianWord[]>,
  corrections: readonly SerbianCorrection[],
) {
  const verbs = new Map<string, SerbianEntry[]>();
  const report: string[] = [];
  const named = new Set(words.keys());
  for (const word of [...words.values()].flat())
    for (const partner of word.partners) named.add(partner);
  for (const [verb, main] of srlex) {
    if (!WORD.test(verb) || !hasPresent(main)) continue;
    const entries = words.get(verb) ?? [];
    const sets = (entries.length ? entries : [undefined]).map((word): SerbianEntry => {
      const cells = emptySerbianCells();
      for (const row of ROWS)
        cells[row] = main[row].map((counts, i) => {
          const others = entries.filter((other) => other !== word);
          const picked = pick(counts, row, i, word, others);
          const form = picked && row === "imperative" ? ekavianImperative(verb, picked) : picked;
          if (form && word?.forms.size && !word.forms.has(form))
            report.push(`${verb}\t${row}\t${i}\t${form}\t${word.cells[row][i] ?? ""}`);
          return form ?? word?.cells[row][i] ?? null;
        });
      const pair = word && pairOf(word, named);
      return {
        meanings: word?.meanings ?? [],
        source: word ? "srlex+wiktionary" : "srlex",
        ...(pair ? { pair } : {}),
        cells,
      };
    });
    verbs.set(verb, unique(sets));
  }
  for (const [verb, entries] of words) {
    if (verbs.has(verb)) continue;
    const sets = entries
      .filter((word) => hasPresent(word.cells))
      .map((word): SerbianEntry => {
        const pair = pairOf(word, named);
        return {
          meanings: word.meanings,
          source: "wiktionary",
          ...(pair ? { pair } : {}),
          cells: word.cells,
        };
      });
    if (sets.length) verbs.set(verb, unique(sets));
  }
  for (const { verb, row, index, wrong, right } of corrections)
    for (const entry of verbs.get(verb) ?? []) {
      const cells = entry.cells[row];
      if (cells[index] === wrong) cells[index] = right;
    }
  return { verbs, report };
}

// --- The frequent verbs -------------------------------------------------------------------------

/**
 * The `most` base forms that have the most words marked `VERB` in the treebank files. Equal counts
 * go in the order of the letters.
 */
export function frequentVerbs(files: readonly string[], most: number): string[] {
  const counts = new Map<string, number>();
  for (const line of files.flatMap((file) => file.split("\n"))) {
    const [, , lemma, part] = line.split("\t");
    if (part === "VERB") counts.set(lemma!, (counts.get(lemma!) ?? 0) + 1);
  }
  const letters = new Intl.Collator("sr-Latn");
  return [...counts]
    .toSorted(([a, x], [b, y]) => y - x || letters.compare(a, b))
    .slice(0, most)
    .map(([verb]) => verb);
}
