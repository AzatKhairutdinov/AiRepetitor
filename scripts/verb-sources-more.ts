// How the build command reads the sources of the verb forms of French, German, Italian, Portuguese,
// Turkish, Japanese and Korean (ADR 0046, 0052). Code only reads forms: no rule here and no model
// writes one.
import { type Cell, NO_FORM, type RowsEntry, SIMPLE_ROWS } from "../libs/formats/src/verbs.ts";
import { turkishForms } from "../libs/formats/src/turkishVerbs.ts";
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

/** Adds an entry. An entry with the same forms as a known one adds only its meanings. */
function addEntry(all: Map<string, RowsEntry[]>, verb: string, entry: RowsEntry): void {
  const entries = all.get(verb) ?? [];
  all.set(verb, entries);
  const key = JSON.stringify([entry.forms, entry.aux]);
  const same = entries.find((e) => JSON.stringify([e.forms, e.aux]) === key);
  if (same)
    same.meanings = [...new Set([...same.meanings, ...entry.meanings])].slice(0, MEANINGS_MOST);
  else entries.push(entry);
}

// --- Wiktionary: tables by person ----------------------------------------------------------------

/** The accents that Italian writes: on the last letter, and on these words of one syllable. */
const ITALIAN_KEPT = new Set("è dà dì può già giù più ciò là lì né sé sì".split(" "));

/** Wiktionary marks the stress of an Italian word, which people do not write. */
export const italianSpelling = (form: string) =>
  form.replace(/\p{L}+/gu, (word) => {
    const vowels = word.match(/[aeiouàèéìíòóùú]+/g)?.length ?? 0;
    const last = vowels < 2 && !ITALIAN_KEPT.has(word) ? "" : word.slice(-1);
    const rest = word.slice(0, word.length - last.length);
    return rest.normalize("NFD").replace(/[̀́]/g, "").normalize("NFC") + last;
  });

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
  if (language === "fr") return { 1: 0, 3: 1, 4: 2 }[at];
  if (language === "de") return { 1: 0, 4: 1 }[at];
  // tu, Lei, noi, voi, Loro, and as in Portuguese.
  return { 1: 0, 2: 1, 3: 2, 4: 3, 5: 4 }[at];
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
          : tags.has("imperfect")
            ? "subjunctiveImperfect"
            : tags.has("future")
              ? "subjunctiveFuture"
              : undefined
      : tags.has("imperfect")
        ? "imperfect"
        : // French «passé simple» is not shown; Italian and Portuguese name their past here.
          tags.has("historic") || tags.has("preterite")
          ? "preterite"
          : tags.has("future")
            ? "future"
            : tags.has("present")
              ? "present"
              : undefined;
  return row && row in SIMPLE_ROWS[language] ? [row, person] : undefined;
}

/** The helper verbs that the table of a French, German or Italian verb names. */
function helpers(language: PersonLanguage, forms: ReturnType<typeof conjugation>): string[] {
  const named = forms.flatMap(({ form, tags }) => {
    if (language === "fr")
      return tags.has("infinitive") && tags.has("multiword-construction")
        ? (/^(avoir|être)/.exec(form)?.[1] ?? [])
        : [];
    return tags.has("auxiliary") ? italianSpelling(form) : [];
  });
  return [...new Set(named)];
}

/** How the «ben» form of each Turkish tense ends. */
const TURKISH_FIRST: Record<string, RegExp> = {
  present: /yorum$/,
  aorist: /(?:r[ıiuü]m|mam|mem)$/,
  preterite: /[dt][ıiuü]m$/,
  inferred: /m[ıiuü]ş[ıiuü]m$/,
  future: /[ae]c[ae]ğ[ıi]m$/,
  necessitative: /m[ae]l[ıi]y[ıi]m$/,
  conditional: /s[ae]m$/,
};

/**
 * The tables of Turkish Wiktionary tag the persons wrong, so the order in a block of one tense says
 * the person: ben, sen, o, biz, siz, onlar.
 */
function turkishCells(forms: ReturnType<typeof conjugation>) {
  const cells = emptyRows("tr");
  const tense: Record<string, string> = {
    continuative: "present",
    aorist: "aorist",
    past: "preterite",
    inferential: "inferred",
    future: "future",
    necessitative: "necessitative",
    conditional: "conditional",
    imperative: "imperative",
  };
  const blocks = new Map<string, string[]>();
  for (const { form, tags } of forms) {
    const rows = Object.keys(tense).filter((tag) => tags.has(tag));
    if (tags.has("negative") || rows.length !== 1) continue;
    const row = tense[rows[0]!]!;
    blocks.set(row, [...(blocks.get(row) ?? []), form]);
  }
  for (const [row, block] of blocks) {
    // Compound tenses share the tag, so the block starts at its shortest form for «ben».
    const ben = TURKISH_FIRST[row];
    const [first] = ben ? block.filter((f) => ben.test(f)).sort((a, b) => a.length - b.length) : [];
    const list = first ? block.slice(block.indexOf(first)) : block;
    const taken = row === "imperative" ? [1, 2, 4, 5].map((i) => list[i]) : list.slice(0, 6);
    cells[row] = cells[row]!.map((_, i) => taken[i] ?? null);
  }
  return cells;
}

/** A form of a reflexive verb without its pronoun, which the app's rules add. */
const BARE: Partial<Record<PersonLanguage, [find: RegExp, put: string][]>> = {
  fr: [
    [/^(?:me |te |se |nous |vous |[mts]['’])/, ""],
    [/-(?:toi|nous|vous)$/, ""],
  ],
  de: [[/ (?:mich|dich|sich|uns|euch)(?= |$)/, ""]],
  it: [
    [/^(?:mi|ti|si|ci|vi) /, ""],
    [/(?:si|ti|ci|vi)$/, ""],
  ],
  pt: [
    [/^(?:me|te|se|nos|vos) /, ""],
    [/mo-nos$/, "mos"],
    [/-(?:me|te|se|nos|vos)$/, ""],
  ],
};

/** Whether the table of a line is the one of a reflexive verb, with the pronoun in its forms. */
function isReflexive(
  language: PersonLanguage,
  word: string,
  forms: ReturnType<typeof conjugation>,
) {
  if (language === "it") return word.endsWith("rsi");
  if (language === "pt") return word.endsWith("-se");
  const ich = forms.find((f) =>
    ["first-person", "singular", "present", "indicative"].every((tag) => f.tags.has(tag)),
  )?.form;
  if (language === "fr") return /^(?:me |m['’])/.test(ich ?? "");
  return language === "de" && / mich(?: |$)/.test(ich ?? "");
}

const withoutPronoun = (language: PersonLanguage, form: string) =>
  BARE[language]!.reduce((text, [find, put]) => text.replace(find, put), form);

/** The verb without its pronoun, as the app looks it up. */
const plain = (word: string) =>
  word
    .replace(/^(?:se |s['’]|sich )/, "")
    .replace(/([aei])rsi$/, "$1re")
    .replace(/([ou])rsi$/, "$1rre")
    .replace(/-se$/, "");

/**
 * Adds the forms of a line of the extract for French, German, Italian, Portuguese or Turkish. A
 * table with pronouns goes into `reflexive`, under the plain verb and without them.
 */
export function addPersonLine(
  language: PersonLanguage,
  all: Map<string, RowsEntry[]>,
  line: WiktionaryLine,
  reflexive: Map<string, RowsEntry[]> = all,
): void {
  if (line.pos !== "verb") return;
  const forms = conjugation(line);
  if (!forms.length) return;
  let cells = emptyRows(language);
  if (language === "tr") cells = turkishCells(forms);
  else {
    const brazil = new Set<string>();
    for (const { form, tags } of forms) {
      const place = placeOf(language, tags);
      if (!place) continue;
      const [row, index] = place;
      const value = form === NO_FORM ? NO_FORM : language === "it" ? italianSpelling(form) : form;
      // The first form of a cell, but a form of Brazil goes before it (ADR 0046). German writes the
      // «e» of the imperative after «t» and «d»: «arbeite», not «arbeit».
      const key = `${row} ${index}`;
      const first = cells[row]![index]?.split(" ")[0];
      const withE =
        language === "de" &&
        row === "imperative" &&
        /[td]$/.test(first ?? "") &&
        value.split(" ")[0] === `${first}e`;
      if (withE || (tags.has("Brazil") && !brazil.has(key))) {
        cells[row]![index] = value;
        brazil.add(key);
      } else cells[row]![index] ??= value;
    }
  }
  if (Object.values(cells).every((row) => row.every((cell) => cell === null))) return;
  // A German table with no imperative at all, as of «wollen», says that the verb has none.
  if (language === "de" && cells.imperative!.every((cell) => cell === null))
    cells.imperative = [NO_FORM, NO_FORM];
  const word = line.word.normalize("NFC");
  if (language !== "tr" && isReflexive(language, word, forms)) {
    for (const [row, list] of Object.entries(cells))
      cells[row] = list.map((cell) => cell && withoutPronoun(language, cell));
    // The helper of a reflexive verb is not the one of the plain verb.
    addEntry(reflexive, plain(word), {
      meanings: meaningsOf(line),
      source: "wiktionary",
      forms: cells,
    });
    return;
  }
  const aux = helpers(language, forms);
  addEntry(all, word, {
    meanings: meaningsOf(line),
    source: "wiktionary",
    forms: cells,
    ...(aux.length ? { aux } : {}),
  });
}

/** A verb that is only reflexive takes the table of its reflexive entry. */
export function addReflexive(
  all: Map<string, RowsEntry[]>,
  reflexive: ReadonlyMap<string, RowsEntry[]>,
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

// The mood and tense of an EAGLES tag such as `VMIP1S0`.
const EAGLES_ROWS: Record<string, string> = {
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

function eaglesPlace(language: "fr" | "it", tag: string): Place | undefined {
  const [, , mood, tense, person, number, gender] = tag;
  if (mood === "G") return ["gerund", 0];
  if (mood === "P") return number === "S" && gender === "M" ? ["participle", 0] : undefined;
  const row = EAGLES_ROWS[`${mood}${tense}`];
  if (!row || !(row in SIMPLE_ROWS[language])) return undefined;
  const at = Number(person) - 1 + (number === "P" ? 3 : 0);
  if (row !== "imperative") return [row, at];
  const index = (language === "fr" ? ["2S", "1P", "2P"] : ["2S", "3S", "1P", "2P", "3P"]).indexOf(
    `${person}${number}`,
  );
  return index < 0 ? undefined : [row, index];
}

/** Adds the lines «form lemma tag» of a French or Italian verb file of FreeLing. */
export function addEaglesLines(
  language: "fr" | "it",
  all: Map<string, SecondVerb>,
  text: string,
): void {
  for (const line of text.split("\n")) {
    const [form, lemma, tag] = line.trim().split(" ");
    if (!form || !lemma || !tag?.startsWith("V")) continue;
    const place = eaglesPlace(language, tag);
    if (place) addSecond(all, lemma, place, form);
  }
}

/** Prefixes that Morphy joins to a form and German writes apart in a sentence. */
const SEPARABLE =
  /^(?:ab|an|auf|aus|bei|ein|fest|fort|her|hin|los|mit|nach|vor|weg|weiter|zu|zurück|zusammen)/;

// The persons of a tag of Morphy such as `VVIP1S`.
const MORPHY_ROWS: Record<string, string> = { IP: "present", IS: "preterite", SS: "conditional" };

/**
 * Adds the lines «form lemma tag» of the German verb file of FreeLing. It joins a separable prefix
 * to its forms, so a verb that can have one is left out.
 */
export function addMorphyLines(all: Map<string, SecondVerb>, text: string): void {
  for (const line of text.split("\n")) {
    const [form, lemma, tag] = line.trim().split(" ");
    if (!form || !lemma || !tag?.startsWith("V") || SEPARABLE.test(lemma)) continue;
    const [, , mood, tense, person, number] = tag;
    if (mood === "P") {
      // The same tag names «gehend».
      if (!/nd$/.test(form)) addSecond(all, lemma, ["participle", 0], form);
    } else if (mood === "M") {
      const plural = tag.endsWith("P");
      addSecond(all, lemma, ["imperative", plural ? 1 : 0], form);
    } else {
      const row = MORPHY_ROWS[`${mood}${tense}`];
      if (row) addSecond(all, lemma, [row, Number(person) - 1 + (number === "P" ? 3 : 0)], form);
    }
  }
}

const MORPHO_ROWS: Record<string, string> = {
  GRD: "gerund",
  PTPST: "participle",
  PRS: "present",
  PRF: "preterite",
  IMPF: "imperfect",
  FUT: "future",
  COND: "conditional",
  SBJR: "subjunctivePresent",
  SBJP: "subjunctiveImperfect",
  SBJF: "subjunctiveFuture",
  IMP: "imperative",
};

/** Adds the lines «form<tab>lemma+V+tense+person+number» of MorphoBr. */
export function addMorphoLines(all: Map<string, SecondVerb>, text: string): void {
  for (const line of text.split("\n")) {
    const [form, analysis = ""] = line.trim().split("\t");
    const [lemma, pos, tense = "", ...rest] = analysis.split("+");
    const row = MORPHO_ROWS[tense];
    if (!form || !lemma || pos !== "V" || !row) continue;
    if (row === "gerund") addSecond(all, lemma, [row, 0], form);
    else if (row === "participle") {
      if (rest.join("+") === "M+SG") addSecond(all, lemma, [row, 0], form);
    } else {
      const [person, number] = rest;
      const at = Number(person) - 1 + (number === "PL" ? 3 : 0);
      // tu, você, nós, vós, vocês.
      const index = row === "imperative" ? [1, 2, 3, 4, 5].indexOf(at) : at;
      if (index >= 0) addSecond(all, lemma, [row, index], form);
    }
  }
}

const UNIMORPH_ROWS: Record<string, string> = {
  "IND;PRS;PROG": "present",
  "IND;PRS;HAB": "aorist",
  "IND;PST": "preterite",
  "INFR;PST": "inferred",
  "IND;FUT": "future",
  IMP: "imperative",
};

/**
 * Adds the positive statements of the lines «lemma<tab>form<tab>features» of UniMorph Turkish. Its
 * forms of necessity break the vowel harmony («oynameliyim»), so none is read: the rules fill them.
 */
export function addUnimorphLines(all: Map<string, SecondVerb>, text: string): void {
  for (const line of text.split("\n")) {
    const [lemma, form, features = ""] = line.trim().split("\t");
    const found = /^V;(.+);([123]);(SG|PL);POS(?:;DECL)?$/.exec(features);
    const row = found && UNIMORPH_ROWS[found[1]!];
    if (!lemma || !form || !row) continue;
    const at = Number(found[2]) - 1 + (found[3] === "PL" ? 3 : 0);
    // sen, o, siz, onlar.
    const index = row === "imperative" ? [1, 2, 4, 5].indexOf(at) : at;
    if (index >= 0) addSecond(all, lemma, [row, index], form);
  }
}

/** A wrong form of the main source, put right by a developer. */
export interface RowsCorrection {
  verb: string;
  row: string;
  index: number;
  wrong: string;
  right: string;
}

/**
 * The sets of forms of each verb. The main source wins. A cell that it lacks takes the form of the
 * second source, and so does a verb that it lacks; Turkish rules fill what is left of it. `report`
 * lists where the two disagree.
 */
export function mergeRows(
  language: PersonLanguage,
  name: string,
  wiktionary: Map<string, RowsEntry[]>,
  second: Map<string, SecondVerb>,
  corrections: readonly RowsCorrection[] = [],
): { verbs: Map<string, RowsEntry[]>; report: string[] } {
  const report: string[] = [];
  const verbs = new Map<string, RowsEntry[]>();
  for (const [verb, entries] of wiktionary) {
    const other = second.get(verb);
    for (const entry of entries) {
      for (const c of corrections)
        if (c.verb === verb && entry.forms[c.row]?.[c.index] === c.wrong)
          entry.forms[c.row]![c.index] = c.right;
      for (const [row, cells] of Object.entries(entry.forms))
        cells.forEach((form, index) => {
          const others = other?.get(`${row} ${index}`);
          if (!others) return;
          if (form === null) {
            cells[index] = others.toSorted()[0]!;
            entry.source = `wiktionary+${name}`;
          } else if (!others.includes(form)) {
            report.push(`${verb}\t${row}\t${index}\t${form}\t${others.join(" ")}`);
          }
        });
    }
    verbs.set(verb, entries);
  }
  for (const [verb, other] of second) {
    if (verbs.has(verb)) continue;
    const rules = language === "tr" ? turkishForms(verb) : undefined;
    const forms = Object.fromEntries(
      Object.entries(emptyRows(language)).map(([row, cells]) => [
        row,
        cells.map(
          (_, index) =>
            other.get(`${row} ${index}`)?.toSorted()[0] ?? rules?.[row]?.[index] ?? null,
        ),
      ]),
    );
    verbs.set(verb, [{ meanings: [], source: name, forms }]);
  }
  return { verbs, report };
}

// --- Japanese: JMdict -----------------------------------------------------------------------------

/** The classes of verbs that the rules of the app cover. */
const JMDICT_CLASS = /&(v1|v1-s|vz|v5[bgkmnrstu]|v5k-s|v5r-i|v5u-s|v5aru|vs-i|vk|vs|vs-s);/g;

const texts = (xml: string, tag: string) =>
  [...xml.matchAll(new RegExp(`<${tag}(?: [^>]*)?>([^<]*)</${tag}>`, "g"))].map((m) => m[1]!);

/**
 * Adds the verbs of one `<entry>` of JMdict under each of their spellings, with the verb class. A
 * noun that takes «する» is the verb with it.
 */
export function addJmdictEntry(all: Map<string, RowsEntry[]>, entry: string): void {
  const spellings = [...texts(entry, "keb"), ...texts(entry, "reb")];
  for (const sense of entry.split("<sense>").slice(1)) {
    for (const [, kind] of texts(sense, "pos").join(" ").matchAll(JMDICT_CLASS)) {
      const meanings = texts(sense, "gloss").slice(0, 3);
      for (const spelling of spellings) {
        const verb = kind === "vs" ? `${spelling}する` : spelling;
        const known = all.get(verb)?.find((e) => e.forms.class![0] === kind);
        if (known)
          known.meanings = [...new Set([...known.meanings, ...meanings])].slice(0, MEANINGS_MOST);
        else
          all.set(verb, [
            ...(all.get(verb) ?? []),
            {
              meanings,
              source: "jmdict",
              forms: { dictionary: [verb], class: [kind!] },
            },
          ]);
      }
    }
  }
}

// --- Korean: Wiktionary ---------------------------------------------------------------------------

/**
 * Adds the base forms of a Korean verb. The honorific table follows the plain one: the request
 * «-(으)세요» is in it, the other forms are in the first.
 */
export function addKoreanLine(all: Map<string, RowsEntry[]>, line: WiktionaryLine): void {
  if (line.pos !== "verb") return;
  const forms = conjugation(line);
  const first = (...tags: string[]) =>
    forms.find((f) => tags.every((tag) => f.tags.has(tag)))?.form;
  const honorific = forms.find(
    (f) =>
      ["imperative", "informal", "polite"].every((tag) => f.tags.has(tag)) &&
      f.form.endsWith("세요"),
  )?.form;
  const found = {
    polite: first("indicative", "informal", "non-past", "polite"),
    politePast: first("indicative", "informal", "past", "polite"),
    future: first("determiner", "formal", "future"),
    go: first("conjunctive", "formal"),
    request: honorific,
  };
  if (!Object.values(found).some(Boolean)) return;
  addEntry(all, line.word.normalize("NFC"), {
    meanings: meaningsOf(line),
    source: "wiktionary",
    forms: Object.fromEntries(Object.entries(found).map(([row, form]) => [row, [form ?? null]])),
  });
}

/**
 * Marks «N하다» and «N되다» whose N is a noun: «안» stands after the noun. A noun of one syllable is
 * often a part of the verb, as in «원하다», so only «일» and «말» count.
 */
export function markNouns(verbs: Map<string, RowsEntry[]>, nouns: ReadonlySet<string>): void {
  for (const [verb, entries] of verbs) {
    const noun = /^(.+)(?:하|되)다$/.exec(verb)?.[1];
    if (noun && nouns.has(noun) && (noun.length > 1 || "일말".includes(noun)))
      for (const entry of entries) entry.forms.noun = [noun];
  }
}
