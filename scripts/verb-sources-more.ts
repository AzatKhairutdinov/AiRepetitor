// How the build command reads the sources of the verb forms of French and German (ADR 0046, 0052).
// Code only reads forms: no rule here and no model writes one.
import { type Cell, NO_FORM, type RowsEntry, SIMPLE_ROWS } from "../libs/formats/src/verbs.ts";
import type { WiktionaryLine } from "./verb-sources.ts";

export type PersonLanguage = keyof typeof SIMPLE_ROWS;

/** Meanings kept for one entry: enough for the Tutor to tell two entries apart. */
const MEANINGS_MOST = 8;

const meaningsOf = (line: WiktionaryLine) =>
  [...new Set((line.senses ?? []).flatMap((s) => s.glosses?.slice(0, 1) ?? []))].slice(
    0,
    MEANINGS_MOST,
  );

/** The forms of the conjugation tables of a line, in their order. */
const conjugation = (line: WiktionaryLine) =>
  (line.forms ?? []).flatMap(({ form, tags = [], source }) =>
    source !== "conjugation" ||
    ["table-tags", "inflection-template", "class"].some((tag) => tags.includes(tag))
      ? []
      : [{ form: form.normalize("NFC"), tags: new Set(tags) }],
  );

const emptyRows = (language: PersonLanguage) =>
  Object.fromEntries(
    Object.entries(SIMPLE_ROWS[language]).map(([row, cells]) => [
      row,
      Array<Cell>(cells).fill(null),
    ]),
  );

/** An entry as Wiktionary gives it: with every form of each cell, by «row index». */
export type ReadEntry = RowsEntry & { variants?: Record<string, string[]> };

/** Adds an entry. An entry with the same forms as a known one adds only its meanings. */
function addEntry(all: Map<string, ReadEntry[]>, verb: string, entry: ReadEntry): void {
  const entries = all.get(verb) ?? [];
  all.set(verb, entries);
  const key = JSON.stringify([entry.forms, entry.aux]);
  const same = entries.find((e) => JSON.stringify([e.forms, e.aux]) === key);
  if (!same) {
    entries.push(entry);
    return;
  }
  same.meanings = [...new Set([...same.meanings, ...entry.meanings])].slice(0, MEANINGS_MOST);
  for (const [cell, forms] of Object.entries(entry.variants ?? {}))
    same.variants![cell] = [...new Set([...(same.variants![cell] ?? []), ...forms])];
}

// --- Wiktionary: tables by person ----------------------------------------------------------------

type Place = [row: string, index: number];

function personOf(tags: ReadonlySet<string>): number | undefined {
  const person = tags.has("third-person")
    ? 2
    : tags.has("second-person") || tags.has("second-person-semantically")
      ? 1
      : tags.has("first-person")
        ? 0
        : undefined;
  return person === undefined ? undefined : person + (tags.has("plural") ? 3 : 0);
}

/** The place of an imperative form, by the persons of the window. */
function imperativeAt(language: PersonLanguage, tags: ReadonlySet<string>): number | undefined {
  const at = personOf(tags);
  if (at === undefined || tags.has("negative")) return undefined;
  // fr: tu, nous, vous. de: du, ihr.
  return language === "fr" ? { 1: 0, 3: 1, 4: 2 }[at] : { 1: 0, 4: 1 }[at];
}

/** The place of a form of the main table; none for a form that the window does not show. */
function placeOf(language: PersonLanguage, tags: ReadonlySet<string>): Place | undefined {
  if (
    [
      "multiword-construction",
      "subordinate-clause",
      "subjunctive-i",
      "infinitive",
      "negative",
      "pluperfect",
      "perfect",
      "anterior",
    ].some((tag) => tags.has(tag))
  )
    return undefined;
  if (tags.has("participle")) {
    if (!tags.has("past"))
      return language === "fr" && tags.has("gerund") ? ["gerund", 0] : undefined;
    return tags.has("feminine") || tags.has("plural") ? undefined : ["participle", 0];
  }
  if (tags.has("gerund")) return ["gerund", 0];
  if (tags.has("imperative")) {
    const index = imperativeAt(language, tags);
    return index === undefined ? undefined : ["imperative", index];
  }
  const person = personOf(tags);
  if (person === undefined) return undefined;
  const row = tags.has("conditional")
    ? "conditional"
    : tags.has("subjunctive")
      ? tags.has("subjunctive-ii")
        ? "conditional"
        : tags.has("present")
          ? "subjunctivePresent"
          : undefined
      : tags.has("imperfect")
        ? "imperfect"
        : // French «passé simple» is not shown: its row is not in the table.
          tags.has("historic") || tags.has("preterite")
          ? "preterite"
          : tags.has("future")
            ? "future"
            : tags.has("present")
              ? "present"
              : undefined;
  return row && row in SIMPLE_ROWS[language] ? [row, person] : undefined;
}

/** The helper verbs that the table of a verb names. */
function helpers(language: PersonLanguage, forms: ReturnType<typeof conjugation>): string[] {
  const named = forms.flatMap(({ form, tags }) => {
    if (language === "fr")
      return tags.has("infinitive") && tags.has("multiword-construction")
        ? (/^(avoir|être)/.exec(form)?.[1] ?? [])
        : [];
    return tags.has("auxiliary") ? form : [];
  });
  return [...new Set(named)];
}

/** A form of a reflexive verb without its pronoun, which the app's rules add. */
const BARE: Record<PersonLanguage, [find: RegExp, put: string][]> = {
  fr: [
    [/^(?:me |te |se |nous |vous |[mts]['’])/, ""],
    [/-(?:toi|nous|vous)$/, ""],
  ],
  de: [[/ (?:mich|dich|sich|uns|euch)(?= |$)/, ""]],
};

/** Whether the table of a line is the one of a reflexive verb, with the pronoun in its forms. */
function isReflexive(language: PersonLanguage, forms: ReturnType<typeof conjugation>) {
  const ich = forms.find((f) =>
    ["first-person", "singular", "present", "indicative"].every((tag) => f.tags.has(tag)),
  )?.form;
  return (language === "fr" ? /^(?:me |m['’])/ : / mich(?: |$)/).test(ich ?? "");
}

const withoutPronoun = (language: PersonLanguage, form: string) =>
  BARE[language].reduce((text, [find, put]) => text.replace(find, put), form);

/** The verb without its pronoun, as the app looks it up. */
const plain = (word: string) => word.replace(/^(?:se |s['’]|sich )/, "");

/**
 * Adds the forms of a line of the extract for French or German. A table with pronouns goes into
 * `reflexive`, under the plain verb and without them.
 */
export function addPersonLine(
  language: PersonLanguage,
  all: Map<string, ReadEntry[]>,
  line: WiktionaryLine,
  reflexive: Map<string, ReadEntry[]> = all,
): void {
  if (line.pos !== "verb") return;
  const forms = conjugation(line);
  if (!forms.length) return;
  const cells = emptyRows(language);
  const variants: Record<string, string[]> = {};
  for (const { form, tags } of forms) {
    const place = placeOf(language, tags);
    if (!place) continue;
    const [row, index] = place;
    // The first form of a cell. German writes the «e» of the imperative after «t» and «d»:
    // «arbeite», not «arbeit».
    const key = `${row} ${index}`;
    const first = cells[row]![index];
    const withE =
      language === "de" &&
      row === "imperative" &&
      /[td]$/.test(first ?? "") &&
      form === `${first}e`;
    if (withE) cells[row]![index] = form;
    else cells[row]![index] ??= form;
    variants[key] = [...new Set([...(variants[key] ?? []), form])];
  }
  if (Object.values(cells).every((row) => row.every((cell) => cell === null))) return;
  // A German table with no imperative at all, as of «wollen», says that the verb has none.
  if (language === "de" && cells.imperative!.every((cell) => cell === null))
    cells.imperative = [NO_FORM, NO_FORM];
  const word = line.word.normalize("NFC");
  if (isReflexive(language, forms)) {
    const bare = (form: string) => withoutPronoun(language, form);
    for (const [row, list] of Object.entries(cells))
      cells[row] = list.map((cell) => cell && bare(cell));
    for (const [cell, list] of Object.entries(variants)) variants[cell] = list.map(bare);
    // The helper of a reflexive verb is not the one of the plain verb.
    addEntry(reflexive, plain(word), {
      meanings: meaningsOf(line),
      source: "wiktionary",
      forms: cells,
      variants,
    });
    return;
  }
  const aux = helpers(language, forms);
  addEntry(all, word, {
    meanings: meaningsOf(line),
    source: "wiktionary",
    forms: cells,
    variants,
    ...(aux.length ? { aux } : {}),
  });
}

/** A verb that is only reflexive takes the table of its reflexive entry. */
export function addReflexive(
  all: Map<string, ReadEntry[]>,
  reflexive: ReadonlyMap<string, ReadEntry[]>,
): void {
  for (const [verb, entries] of reflexive) if (!all.has(verb)) all.set(verb, entries);
}

// --- The second sources --------------------------------------------------------------------------

/** The forms of one verb of a second source: every form of each cell, by «row index». */
export type SecondVerb = Map<string, string[]>;

function addSecond(all: Map<string, SecondVerb>, lemma: string, place: Place, form: string): void {
  const verb = all.get(lemma) ?? new Map<string, string[]>();
  all.set(lemma, verb);
  const key = place.join(" ");
  if (!verb.get(key)?.includes(form)) verb.set(key, [...(verb.get(key) ?? []), form]);
}

// The mood and tense of an EAGLES tag such as `VMIP1S0`. The passé simple is not shown.
const EAGLES_ROWS: Record<string, string> = {
  IP: "present",
  II: "imperfect",
  IF: "future",
  IC: "conditional",
  SP: "subjunctivePresent",
  M0: "imperative",
  MP: "imperative",
};

function eaglesPlace(tag: string): Place | undefined {
  const [, , mood, tense, person, number, gender] = tag;
  if (mood === "G") return ["gerund", 0];
  if (mood === "P") return number === "S" && gender === "M" ? ["participle", 0] : undefined;
  const row = EAGLES_ROWS[`${mood}${tense}`];
  if (!row) return undefined;
  if (row !== "imperative") return [row, Number(person) - 1 + (number === "P" ? 3 : 0)];
  const index = ["2S", "1P", "2P"].indexOf(`${person}${number}`);
  return index < 0 ? undefined : [row, index];
}

/** Adds the lines «form lemma tag» of a French verb file of FreeLing. */
export function addEaglesLines(all: Map<string, SecondVerb>, text: string): void {
  for (const line of text.split("\n")) {
    const [form, lemma, tag] = line.trim().split(" ");
    if (!form || !lemma || !tag?.startsWith("V")) continue;
    const place = eaglesPlace(tag);
    if (place) addSecond(all, lemma, place, form);
  }
}

// The persons of a tag of Morphy such as `VVIP1S`.
const MORPHY_ROWS: Record<string, string> = { IP: "present", IS: "preterite", SS: "conditional" };

/**
 * Adds the lines «form lemma tag» of the German verb file of FreeLing. It joins a separable prefix
 * to its forms: «aufstehe».
 */
export function addMorphyLines(all: Map<string, SecondVerb>, text: string): void {
  for (const line of text.split("\n")) {
    const [form, lemma, tag] = line.trim().split(" ");
    if (!form || !lemma || !tag?.startsWith("V")) continue;
    const [, , mood, tense, person, number] = tag;
    if (mood === "P") {
      // The same tag names «gehend».
      if (!form.endsWith("nd")) addSecond(all, lemma, ["participle", 0], form);
    } else if (mood === "M") {
      const plural = tag.endsWith("P");
      addSecond(all, lemma, ["imperative", plural ? 1 : 0], form);
    } else {
      const row = MORPHY_ROWS[`${mood}${tense}`];
      if (row) addSecond(all, lemma, [row, Number(person) - 1 + (number === "P" ? 3 : 0)], form);
    }
  }
}

/** A form that a person puts right. */
export interface RowsCorrection {
  verb: string;
  row: string;
  index: number;
  /** The form to put right; without it, the cell is one where the two sources differ. */
  wrong?: string;
  right: string;
}

/**
 * The sets of forms of each verb. The main source gives them. A cell that it lacks takes the form of
 * the second source. Where the two give different forms, the set names the cell and both, so it gets
 * no table until a correction puts the right form. `report` lists these cells too.
 */
export function mergeRows(
  language: PersonLanguage,
  name: string,
  wiktionary: Map<string, ReadEntry[]>,
  second: Map<string, SecondVerb>,
  corrections: readonly RowsCorrection[] = [],
): { verbs: Map<string, RowsEntry[]>; report: string[] } {
  const report: string[] = [];
  const verbs = new Map<string, RowsEntry[]>();
  for (const [verb, entries] of wiktionary) {
    // Every form of each cell in any table of the verb: «wiegen» has a weak and a strong one.
    const known = new Set(
      entries.flatMap(({ variants = {} }) =>
        Object.entries(variants).flatMap(([cell, forms]) => forms.map((f) => `${cell} ${f}`)),
      ),
    );
    const merged = entries.map(({ variants = {}, ...entry }) => {
      // The second source joins «stehe auf», so it has no form of such a table to compare.
      const split = Object.values(entry.forms).some((cells) => cells.some((f) => f?.includes(" ")));
      const other = split ? undefined : second.get(verb);
      const differs: NonNullable<RowsEntry["differs"]> = [];
      for (const [row, cells] of Object.entries(entry.forms))
        cells.forEach((form, index) => {
          const cell = `${row} ${index}`;
          const others = other?.get(cell);
          // Wiktionary says that a form of `NO_FORM` does not exist: the table has no line for it.
          const differ =
            form !== null &&
            form !== NO_FORM &&
            others !== undefined &&
            !others.some((f) => known.has(`${cell} ${f}`));
          const fix = corrections.find(
            (c) =>
              c.verb === verb &&
              c.row === row &&
              c.index === index &&
              (c.wrong === undefined ? differ : c.wrong === form),
          );
          if (fix) cells[index] = fix.right;
          else if (!others || form === NO_FORM) return;
          else if (form === null) {
            cells[index] = others.toSorted()[0]!;
            entry.source = `wiktionary+${name}`;
          } else if (differ) {
            differs.push({ row, index, forms: [form, ...others] });
            report.push(`${verb}\t${row}\t${index}\t${form}\t${others.join(" ")}`);
          } else if (!others.includes(form))
            // Both sources give another form of the cell, as «lege» next to «leg».
            cells[index] = variants[cell]?.find((f) => others.includes(f)) ?? form;
        });
      return differs.length ? { ...entry, differs } : entry;
    });
    verbs.set(verb, merged);
  }
  // Only the second source has these verbs. German ones get no table: Morphy joins a separable
  // prefix, and nothing says which of its verbs have one.
  for (const [verb, other] of language === "de" ? [] : second) {
    if (verbs.has(verb)) continue;
    const forms = Object.fromEntries(
      Object.entries(emptyRows(language)).map(([row, cells]) => [
        row,
        cells.map((_, index) => other.get(`${row} ${index}`)?.toSorted()[0] ?? null),
      ]),
    );
    verbs.set(verb, [{ meanings: [], source: name, forms }]);
  }
  return { verbs, report };
}
