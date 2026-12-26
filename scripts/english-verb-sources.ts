// How the build command reads the sources of the English verb forms (ADR 0046, 0051): the Wiktionary
// extract of kaikki.org is the main source, AGID is the second one. Code only reads forms: no rule
// here and no model writes one.
import {
  type Cell,
  ENGLISH_FORMS,
  type EnglishEntry,
  type EnglishForm,
  NO_FORM,
} from "../libs/formats/src/verbs.ts";

// --- Wiktionary ---------------------------------------------------------------------------------

/** The fields that we read of a line of the kaikki.org extract. */
export interface EnglishLine {
  word: string;
  pos: string;
  senses?: { glosses?: string[]; tags?: string[] }[];
  forms?: { form: string; tags?: string[]; source?: string }[];
}

/** The forms that one entry of Wiktionary lists, before one form of each kind is picked. */
export interface WiktionaryVerb {
  meanings: string[];
  /** The forms of each kind; `NO_FORM` for a kind that the entry lists as rare only. */
  forms: Record<EnglishForm, string[]>;
}

/** The tags of a form that say which form of the verb it is. */
const KIND_TAGS = new Set(["third-person", "singular", "present", "past", "participle"]);
/** The other tags of a form in everyday use. A form with another tag is left out. */
const COMMON_TAGS = new Set(["US", "UK", "common", "also", "especially", "usually"]);
/** An entry with only such meanings is not about the verb of today. */
const OLD_TAGS = new Set(["obsolete", "archaic", "dialectal", "nonstandard", "rare"]);
/** Meanings kept for one entry: enough for the Tutor to tell two entries apart. */
const MEANINGS_MOST = 8;

function kindOf(tags: readonly string[]): EnglishForm | undefined {
  if (tags.includes("participle"))
    return tags.includes("present") ? "ing" : tags.includes("past") ? "participle" : undefined;
  if (tags.includes("past")) return "past";
  return ["third-person", "singular", "present"].every((t) => tags.includes(t))
    ? "third"
    : undefined;
}

/**
 * The forms of the headword line of an entry, which has them for each verb in one shape. The tables
 * of conjugation, which few entries have, are not read. None for an entry that lists no form.
 */
export function headForms(line: EnglishLine): WiktionaryVerb | undefined {
  const senses = line.senses ?? [];
  if (line.pos !== "verb" || senses.every((s) => s.tags?.some((t) => OLD_TAGS.has(t)))) return;
  const forms: Record<EnglishForm, string[]> = { third: [], past: [], participle: [], ing: [] };
  const rare = new Set<EnglishForm>();
  for (const { form, tags = [], source } of line.forms ?? []) {
    const kind = source === undefined ? kindOf(tags) : undefined;
    if (!kind) continue;
    if (tags.every((t) => KIND_TAGS.has(t) || COMMON_TAGS.has(t))) forms[kind].push(form);
    else if (tags.includes("rare")) rare.add(kind);
  }
  for (const kind of rare) if (!forms[kind].length) forms[kind] = [NO_FORM];
  if (ENGLISH_FORMS.every((kind) => !forms[kind].length)) return;
  const meanings = [...new Set(senses.flatMap((s) => s.glosses?.slice(0, 1) ?? []))];
  return { meanings: meanings.slice(0, MEANINGS_MOST), forms };
}

/** Adds the entry of a line. A word with a capital letter is a name, which «Словарь» has not. */
export function addEnglishLine(all: Map<string, WiktionaryVerb[]>, line: EnglishLine): void {
  if (line.word !== line.word.toLowerCase()) return;
  const entry = headForms(line);
  if (!entry) return;
  all.set(line.word, [...(all.get(line.word) ?? []), entry]);
}

// --- AGID ---------------------------------------------------------------------------------------

interface AgidForm {
  form: string;
  /** Whether AGID says which meaning of the verb takes it, as «lay {recline}». */
  explained: boolean;
}

/** The forms of one verb of AGID, in its order. */
export type AgidVerb = Record<EnglishForm, AgidForm[]> & {
  /** The second past form, which only «be» has: «were». */
  secondPast?: string;
};

/**
 * The forms of one kind: «dived, dove 1». A form with a mark after it is likely a wrong one, and a
 * form of level 2 is hardly ever used.
 */
function agidForms(text: string): AgidForm[] {
  return text.split(", ").flatMap((entry) => {
    const [, form, mark, level, explanation] =
      /^([A-Za-z']+)([~<!?]*)(?: ([\d.]+))?( \{.*\})?$/.exec(entry.trim()) ?? [];
    if (!form || mark || Number(level ?? 0) >= 2) return [];
    return [{ form, explained: explanation !== undefined }];
  });
}

/**
 * The verbs of the file `infl.txt`. A line is «lemma V: past | past participle | -ing | -s», with no
 * past participle when it is the past. «be» has more forms. A part of speech with «?» is a guess.
 */
export function agidVerbs(text: string): Map<string, AgidVerb> {
  const verbs = new Map<string, AgidVerb>();
  for (const line of text.split("\n")) {
    const [, verb, rest] = /^(\S+) V: (.+)$/.exec(line.trim()) ?? [];
    if (!verb || verb !== verb.toLowerCase()) continue;
    const kinds = rest!.split(" | ").map(agidForms);
    if (verb === "be") {
      // was | were | been | being | am | are | is | are
      const [past, plural, participle, ing, , , third] = kinds;
      const secondPast = plural![0]!.form;
      verbs.set(verb, {
        third: third!,
        past: past!,
        participle: participle!,
        ing: ing!,
        secondPast,
      });
    } else if (kinds.length === 3 || kinds.length === 4) {
      const [ing, third] = kinds.slice(-2);
      const past = kinds[0]!;
      const participle = kinds.length === 4 ? kinds[1]! : past;
      verbs.set(verb, { third: third!, past, participle, ing: ing! });
    }
  }
  return verbs;
}

// --- The two sources together -------------------------------------------------------------------

/** A wrong form of the main source, put right by a developer. */
export interface EnglishCorrection {
  verb: string;
  form: EnglishForm;
  wrong: string;
  right: string;
}

interface Merge {
  verb: string;
  second: AgidVerb | undefined;
  /** Whether the verb has two or more entries: a form with an explanation may be of another one. */
  several: boolean;
  corrections: readonly EnglishCorrection[];
  report: string[];
}

/** The set of forms of one entry of Wiktionary, with the forms of AGID in the cells it lacks. */
function entryOf(entry: WiktionaryVerb, merge: Merge): EnglishEntry {
  const { verb, second, several, corrections, report } = merge;
  let filled = false;
  // A modal verb, as «can», has no «-s» and no more forms than its entry lists.
  const modal = entry.forms.third.includes(verb);
  const cells = (kind: EnglishForm): Cell[] => {
    const listed = entry.forms[kind];
    const others = second?.[kind] ?? [];
    // Of two forms of one meaning, as «learned» and «learnt», the one that AGID lists first.
    let form: Cell = others.find((other) => listed.includes(other.form))?.form ?? listed[0] ?? null;
    if (form === null && !modal) {
      form = others.find((other) => !several || !other.explained)?.form ?? null;
      filled ||= form !== null;
    } else if (form !== null && form !== NO_FORM && others.length) {
      if (!others.some((other) => other.form === form))
        report.push(`${verb}\t${kind}\t${form}\t${others.map((o) => o.form).join(" ")}`);
    }
    const right = corrections.find((c) => c.verb === verb && c.form === kind && c.wrong === form);
    return [right?.right ?? form];
  };
  const forms = {
    third: cells("third"),
    past: cells("past"),
    participle: cells("participle"),
    ing: cells("ing"),
  };
  const source = filled ? "wiktionary+agid" : "wiktionary";
  return { meanings: entry.meanings, source, forms };
}

/** The set of a verb that only AGID has. */
function agidEntry({ secondPast, ...second }: AgidVerb): EnglishEntry {
  const first = (kind: EnglishForm) => [second[kind][0]?.form ?? null];
  const forms = {
    third: first("third"),
    past: [...first("past"), ...(secondPast ? [secondPast] : [])],
    participle: first("participle"),
    ing: first("ing"),
  };
  return { meanings: [], source: "agid", forms };
}

/** Sets with the same forms are one. Only a verb with two sets needs their meanings. */
function distinct(entries: readonly EnglishEntry[]): EnglishEntry[] {
  const sets = new Map<string, EnglishEntry>();
  for (const entry of entries) {
    const forms = JSON.stringify(entry.forms);
    const known = sets.get(forms);
    if (!known) sets.set(forms, { ...entry });
    else
      known.meanings = [...new Set([...known.meanings, ...entry.meanings])].slice(0, MEANINGS_MOST);
  }
  return sets.size > 1
    ? [...sets.values()]
    : [...sets.values()].map((e) => ({ ...e, meanings: [] }));
}

/**
 * The sets of forms of each verb. The main source wins. A cell that it lacks takes the form of AGID,
 * and so does a verb that it lacks. `report` lists where the two disagree.
 */
export function mergeEnglish(
  wiktionary: ReadonlyMap<string, WiktionaryVerb[]>,
  agid: ReadonlyMap<string, AgidVerb>,
  corrections: readonly EnglishCorrection[] = [],
): { verbs: Map<string, EnglishEntry[]>; report: string[] } {
  const report: string[] = [];
  const verbs = new Map<string, EnglishEntry[]>();
  for (const [verb, entries] of wiktionary) {
    const merge = {
      verb,
      second: agid.get(verb),
      several: entries.length > 1,
      corrections,
      report,
    };
    verbs.set(verb, distinct(entries.map((entry) => entryOf(entry, merge))));
  }
  for (const [verb, second] of agid) if (!verbs.has(verb)) verbs.set(verb, [agidEntry(second)]);
  return { verbs, report };
}
