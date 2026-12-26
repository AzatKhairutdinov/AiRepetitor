// The table by person of a French or German verb from its stored sets
// of forms and fixed rules (ADR 0050, 0056). No model writes a form. The rules make the compound
// tenses with the helper verb, both genders of an agreeing French participle and the «-e» of a German
// imperative, and add the pronouns of a reflexive verb. A table is full only when each form that
// exists is there and the sources give the same ones. A verb gets one only where the rules are sure
// of its helper verb and, for a reflexive verb, of its pronoun and of its participle.
import {
  type Cell,
  NO_FORM,
  type RowsEntry,
  type RowsGroup,
  SIMPLE_ROWS,
} from "@airepetitor/formats/verbs";

import { NEEDS_E, PERSON_MODELS } from "./personRegular.ts";

export type PersonCode = keyof typeof SIMPLE_ROWS;

type Difference = NonNullable<RowsEntry["differs"]>[number];

/** The groups of the window, as of a Spanish verb. */
const GROUP_TITLES = ["Настоящее и прошедшее", "Будущее и условие", "Желание и просьба"];
const NOW = "что делаю сейчас или обычно";
const OFTEN = "что делал раньше, часто";
const BEFORE = "что случилось ещё раньше";
const WILL = "что сделаю";
const WOULD = "что сделал бы";
const WISH = "после «хочу, чтобы…»";
const ASK = "просьба или приказ";

/** A tense of the table: its row, its name in the language, when to use it and its group. */
type Tense = [row: string, name: string, use: string, group: 0 | 1 | 2];

interface PersonRules {
  persons: string[];
  imperative: string[];
  tenses: Tense[];
  /** The forms of the head of the window: the label and the row. */
  head: [label: string | undefined, row: string][];
}

export const PERSON_RULES: Record<PersonCode, PersonRules> = {
  fr: {
    persons: ["je", "tu", "il / elle", "nous", "vous", "ils / elles"],
    imperative: ["tu", "nous", "vous"],
    tenses: [
      ["present", "Présent", NOW, 0],
      ["perfect", "Passé composé", "что сделал в прошлом", 0],
      ["imperfect", "Imparfait", OFTEN, 0],
      ["pluperfect", "Plus-que-parfait", BEFORE, 0],
      ["future", "Futur simple", WILL, 1],
      ["conditional", "Conditionnel présent", WOULD, 1],
      ["subjunctivePresent", "Subjonctif présent", WISH, 2],
      ["imperative", "Impératif", ASK, 2],
    ],
    head: [
      ["Participes", "gerund"],
      [undefined, "participle"],
    ],
  },
  de: {
    persons: ["ich", "du", "er / sie / es", "wir", "ihr", "sie / Sie"],
    imperative: ["du", "wir", "ihr", "Sie"],
    tenses: [
      ["present", "Präsens", NOW, 0],
      ["perfect", "Perfekt", "что сделал, в разговоре", 0],
      ["preterite", "Präteritum", "что было раньше, в рассказе", 0],
      ["pluperfect", "Plusquamperfekt", BEFORE, 0],
      ["future", "Futur I", WILL, 1],
      ["conditional", "Konjunktiv II", WOULD, 1],
      ["imperative", "Imperativ", ASK, 2],
    ],
    head: [
      ["Partizip II", "participle"],
      [undefined, "aux"],
    ],
  },
};

export const PERSON_GROUPS = GROUP_TITLES;

export type PersonTable = Record<string, Cell[]>;

const HELPERS = {
  fr: {
    avoir: {
      perfect: "ai,as,a,avons,avez,ont",
      pluperfect: "avais,avais,avait,avions,aviez,avaient",
    },
    être: {
      perfect: "suis,es,est,sommes,êtes,sont",
      pluperfect: "étais,étais,était,étions,étiez,étaient",
    },
  },
  de: {
    haben: {
      perfect: "habe,hast,hat,haben,habt,haben",
      pluperfect: "hatte,hattest,hatte,hatten,hattet,hatten",
    },
    sein: { perfect: "bin,bist,ist,sind,seid,sind", pluperfect: "war,warst,war,waren,wart,waren" },
  },
} as Record<PersonCode, Record<string, Record<string, string>>>;
const WERDEN = ["werde", "wirst", "wird", "werden", "werdet", "werden"];

/** The French verbs that take «être», as the grammar books list them. */
const ETRE = new Set(
  "aller advenir arriver décéder descendre devenir entrer intervenir monter mourir naître partir parvenir passer redescendre redevenir remonter renaître rentrer repartir ressortir rester retomber retourner revenir sortir survenir tomber venir".split(
    " ",
  ),
);
/**
 * German verbs that name both helpers and whose main use takes «haben», or «sein», and those with
 * both in use. A verb on no list gets no table. Each entry follows the dictionaries DWDS and Duden.
 */
const HABEN = new Set("bekommen hängen liegen sitzen stehen tanzen unterstehen".split(" "));
const SEIN = new Set(
  "abfahren abfliegen aufstehen eingehen fahren fliegen fliehen joggen klettern kriechen landen laufen losfahren mitfahren passieren reisen reiten rennen rollen schwimmen segeln springen verlaufen wandern wegfahren zurückfahren".split(
    " ",
  ),
);
const BOTH = new Set(
  "antreten brechen rücken scheiden starten stoßen stürzen treiben treten unterliegen übersetzen ziehen zurückziehen".split(
    " ",
  ),
);
/**
 * German reflexive verbs whose pronoun is surely «mich», not «mir». The word alone does not tell, so
 * another reflexive verb gets no table.
 */
const ACCUSATIVE = new Set(
  "amüsieren ändern anschließen anziehen ärgern aufhalten auflösen aufregen ausruhen äußern ausziehen bedanken beeilen befassen befinden begeben begnügen beklagen bemühen benehmen beraten beruhigen beschäftigen beschweren besinnen bessern beteiligen betrinken beugen bewähren bewegen bewerben beziehen blamieren bücken drehen duschen eignen einigen einmischen einsetzen empören entfernen entscheiden entschließen entschuldigen entspannen entwickeln ereignen erfreuen ergeben erheben erholen erinnern erkälten erkundigen erstrecken fragen freuen fühlen fürchten gedulden gewöhnen hinlegen hinsetzen hüten informieren interessieren irren konzentrieren kümmern langweilen lohnen melden nähern niederlassen orientieren rächen rasieren räuspern schämen schließen schminken sehnen setzen sorgen spezialisieren sträuben streiten täuschen treffen trennen umdrehen umsehen umziehen unterhalten verabreden verabschieden verändern verbessern verbeugen verfahren verhalten vergrößern verheiraten verringern sammeln verirren verkleiden verlassen verlaufen verletzen verlieben verloben verrechnen verschlechtern verspäten verstecken verstehen vertragen verwandeln vorbereiten waschen wehren weigern wenden widmen wiederholen wundern zurückziehen".split(
    " ",
  ),
);
/** French reflexive verbs whose «se» says «to whom»: the participle stays as it is. */
const INDIRECT = new Set(
  "acheter adjuger approprier arroger attribuer complaire convenir demander déplaire interdire jurer mentir nuire octroyer pardonner parler payer permettre plaire procurer promettre rappeler reprocher ressembler rire souhaiter sourire succéder suffire survivre téléphoner".split(
    " ",
  ),
);
/**
 * French reflexive verbs whose participle surely agrees. The word alone does not tell, so a verb on
 * neither list gets no table. A participle in «s» changes too, as «assise», so its verb is listed.
 */
const AGREEING = new Set(
  "abonner absenter abstenir adapter adonner adresser affairer affoler agenouiller agiter allonger amuser apercevoir approcher appuyer arrêter asseoir associer attacher attaquer attarder attendre baigner baisser balader battre blesser blottir bouger bronzer brosser cacher calmer changer charger coiffer comprendre compromettre concentrer conformer consacrer contenter coucher débarrasser débrouiller décider déclarer décourager défendre dépêcher déplacer dérouler déshabiller détendre développer diriger disputer dissoudre distinguer divorcer doucher écrier écrouler efforcer élancer élever éloigner emparer empresser endormir énerver enfermer enfuir engager ennuyer enquérir enrhumer entendre entraîner entremettre envoler éprendre équiper établir étendre étonner évader évanouir éveiller excuser exclamer exercer exprimer fâcher fatiguer fiancer fier figer former habiller habituer hâter inquiéter inscrire installer intéresser laver lever maquiller marier méfier méprendre mettre moquer mouvoir noyer occuper opposer passer peigner perdre plaindre précipiter prendre préoccuper préparer présenter presser produire promener raser rapprocher rasseoir rattraper réconcilier reculer réfugier régaler réjouir relever remettre rencontrer rendre renseigner reposer reprendre résigner retirer retourner retrouver réunir réveiller révolter sacrifier sauver sentir séparer servir soumettre souvenir spécialiser suicider surprendre tenir terminer tourner tromper trouver vanter vêtir volatiliser".split(
    " ",
  ),
);

/**
 * The helper verbs of the past tenses of a verb, from the ones that its source names: one, or both
 * German ones where both are in use. None where the source names both and the rules are not sure.
 */
function helpersOf(language: PersonCode, verb: string, aux: string[], reflexive: boolean) {
  if (language === "fr")
    return reflexive || (aux.includes("être") && (ETRE.has(verb) || !aux.includes("avoir")))
      ? ["être"]
      : ["avoir"];
  if (reflexive || !aux.includes("sein")) return ["haben"];
  if (!aux.includes("haben") || SEIN.has(verb)) return ["sein"];
  if (HABEN.has(verb)) return ["haben"];
  return BOTH.has(verb) ? ["haben", "sein"] : [];
}

/** The verb without its reflexive pronoun. */
export const plainVerb = (language: PersonCode, verb: string) =>
  verb.replace(language === "fr" ? /^(?:se |s'|s’)/ : /^sich /, "");

/** What the rules are not sure of in the table of a verb; a table with such a doubt is not shown. */
function doubtOf(language: PersonCode, verb: string, aux: string[]) {
  const base = plainVerb(language, verb);
  const reflexive = base !== verb;
  if (!helpersOf(language, base, aux, reflexive).length) return "helper";
  if (!reflexive) return undefined;
  const sure = language === "de" ? ACCUSATIVE.has(base) : AGREEING.has(base) || INDIRECT.has(base);
  return sure ? undefined : "pronoun";
}

const exists = (form: Cell): form is string => form !== null && form !== NO_FORM;
const each = (forms: Cell[], change: (form: string, i: number) => string) =>
  forms.map((form, i) => (exists(form) ? change(form, i) : form));

/** Puts a word into a German form after its first word: «freue mich», «habe mich gefreut». */
const insert = (form: string, word: string, after = 1) =>
  form.split(" ").toSpliced(after, 0, word).join(" ");

const PRONOUNS = {
  fr: ["me", "te", "se", "nous", "vous", "se"],
  de: ["mich", "dich", "sich", "uns", "euch", "sich"],
};

/** The French pronoun before a form: «t'es», «m'habille»; «h» only for a verb that has «s'». */
function french(pronoun: string, form: string, mute: boolean) {
  const vowel = /^[aàâeéèêiîoôuù]/.test(form) || (mute && form.startsWith("h"));
  return vowel && pronoun.endsWith("e") ? `${pronoun.slice(0, -1)}'${form}` : `${pronoun} ${form}`;
}

/**
 * The imperative of a reflexive verb, whose pronoun follows the form: in German before the prefix of
 * a separable verb, and after «wir» and «Sie»: «schließ dich an», «schließen Sie sich an».
 */
function reflexiveImperative(language: PersonCode, forms: Cell[]): Cell[] {
  return each(forms, (form, i) =>
    language === "fr"
      ? `${form}-${["toi", "nous", "vous"][i]}`
      : insert(form, ["dich", "uns", "euch", "sich"][i]!, i % 2 ? 2 : 1),
  );
}

/**
 * A French participle that agrees, with both genders, in the cell `i` of a row: «allé(e)»,
 * «allé(e)s», and for «vous», one person or many, «allé(e)(s)». Where brackets would give a wrong
 * word, the words stand in full: «assis / assise(s)», «dû / due».
 */
function bothGenders(participle: string, i: number): string {
  const vous = i === 4;
  const plural = i === 3 || i === 5;
  // «dû» loses the accent in its other forms: «due», «dus», «dues».
  if (participle.endsWith("û")) {
    const stem = `${participle.slice(0, -1)}u`;
    const several = `${stem}s / ${stem}es`;
    if (plural) return several;
    return `${participle} / ${stem}e${vous ? ` / ${several}` : ""}`;
  }
  // The feminine of «dissous» and «absous» has a «t».
  if (participle.endsWith("sous"))
    return `${participle} / ${participle.slice(0, -1)}te${vous ? "(s)" : plural ? "s" : ""}`;
  // The masculine of «assis» is the same in the plural.
  if (/[sx]$/.test(participle))
    return vous ? `${participle} / ${participle}e(s)` : `${participle}(${plural ? "es" : "e"})`;
  return `${participle}(e)${vous ? "(s)" : plural ? "s" : ""}`;
}

/** The words of a word with letters in brackets: «allé(e)s» is «allés» and «allées». */
const spelled = (word: string): string[] => {
  const found = /\((\w+)\)/.exec(word);
  if (!found) return [word];
  return [word.replace(found[0], ""), word.replace(found[0], found[1]!)].flatMap(spelled);
};

/**
 * Each form that a cell of a table stands for, as a sentence has it: «habe / bin gezogen» is «habe
 * gezogen» and «bin gezogen», «suis allé(e)» is «suis allé» and «suis allée».
 */
export function singleForms(language: PersonCode, form: string): string[] {
  const parts = form.split(" / ");
  if (language === "de") {
    // The participle stands after the last helper.
    const rest = parts.at(-1)!.replace(/^\S+/, "");
    return parts.map((part) => `${part.split(" ")[0]}${rest}`);
  }
  // Each other word after a «/» takes the place of the last word before the first one.
  const at = parts[0]!.lastIndexOf(" ") + 1;
  const before = parts[0]!.slice(0, at);
  return [parts[0]!.slice(at), ...parts.slice(1)].flatMap(spelled).map((word) => before + word);
}

/**
 * The «du» imperative with the «-e» of the textbooks, as «richte ein»: after a stem in «d», «t», «ig»
 * or a consonant with «m» or «n», where the present keeps the vowel of the verb. «tritt» is no part
 * of «treten», and «hältst» does not start with «halt», so they get none.
 */
function withE(verb: string, imperative: Cell, present: Cell): Cell {
  if (!exists(imperative)) return imperative;
  const [stem = ""] = imperative.split(" ");
  const sameVowel = verb.includes(stem) && `${present}`.startsWith(stem);
  return sameVowel && (NEEDS_E.test(stem) || stem.endsWith("ig"))
    ? imperative.replace(stem, `${stem}e`)
    : imperative;
}

/** The whole table of a verb from its simple tenses. */
function tableOf(
  language: PersonCode,
  verb: string,
  simple: Record<string, Cell[]>,
  aux: string[],
): PersonTable {
  const base = plainVerb(language, verb);
  const reflexive = base !== verb;
  // A table with a doubt is not shown, so any helper completes it.
  const found = helpersOf(language, base, aux, reflexive);
  const helpers = found.length ? found : ["haben"];
  const agrees = helpers[0] === "être" && !(reflexive && INDIRECT.has(base));
  const table: PersonTable = { ...simple };
  const participle = simple.participle?.[0] ?? null;
  // A person that the verb has no simple form of, as «je» of «falloir», has no compound one.
  const has = (i: number) =>
    simple.present![i] !== NO_FORM || (simple.imperfect ?? simple.preterite)![i] !== NO_FORM;
  for (const row of ["perfect", "pluperfect"]) {
    const lists = helpers.map((helper) => HELPERS[language][helper]![row]!.split(","));
    table[row] = lists[0]!.map((_, i) => {
      if (!has(i)) return NO_FORM;
      if (!exists(participle)) return participle;
      // «habe / bin», where both German helpers are in use.
      const auxiliary = lists.map((list) => list[i]).join(" / ");
      return `${auxiliary} ${agrees ? bothGenders(participle, i) : participle}`;
    });
  }
  if (language === "de") {
    table.future = WERDEN.map((werden, i) => (has(i) ? `${werden} ${base}` : NO_FORM));
    const [du = null, ihr = null] = simple.imperative!;
    // «wir» and «Sie» take the form of the present; «sein» has its own.
    const polite = (i: number, pronoun: string) =>
      du === NO_FORM
        ? NO_FORM
        : base === "sein"
          ? `seien ${pronoun}`
          : simple.present![i] === null
            ? null
            : insert(simple.present![i]!, pronoun);
    const first = withE(base, du, simple.present![1]!);
    table.imperative = [first, polite(3, "wir"), ihr, polite(5, "Sie")];
    table.aux = [helpers.join(" / ")];
  }
  if (!reflexive) return table;

  const pronouns = PRONOUNS[language];
  const mute = /^s['’]/.test(verb);
  const before = (form: string, i: number) =>
    // «freue mich».
    language === "de" ? insert(form, pronouns[i]!) : french(pronouns[i]!, form, mute);
  for (const [row, forms] of Object.entries(table)) {
    if (["participle", "gerund", "aux", "imperative"].includes(row)) continue;
    table[row] = each(forms, before);
  }
  table.imperative = reflexiveImperative(language, table.imperative!);
  if (table.gerund) table.gerund = each(table.gerund, (form) => french("se", form, mute));
  return table;
}

/** The table a verb has when it follows the rule; none for a verb with no regular model. */
export function regularTable(language: PersonCode, verb: string, table: PersonTable) {
  const base = plainVerb(language, verb);
  const present = (table.present ?? []).map((form) =>
    // The model reads the present without the pronoun.
    exists(form) && base !== verb && language === "de"
      ? form.replace(/ (?:mich|dich|sich|uns|euch)(?= |$)/, "")
      : (form ?? ""),
  );
  const model = PERSON_MODELS[language](base, { present });
  if (!model) return undefined;
  const regular = tableOf(
    language,
    verb,
    model,
    // The head of a table names both helpers as «haben / sein».
    table.aux?.filter(exists).flatMap((aux) => aux.split(" / ")) ?? helperFromPast(language, table),
  );
  // A German imperative follows the rule with and without the «e»: «mach», «mache», «biet an».
  const du = regular.imperative![0];
  const shown = table.imperative?.[0];
  const bare = (form: string) => form.replace(/^(\S+)e(?= |$)/, "$1");
  if (language === "de" && du && shown && bare(du) === bare(shown)) regular.imperative![0] = shown;
  return regular;
}

/**
 * Whether a form does not follow the rule. A French verb in «-oir» or «-oire», as «voir», has no
 * regular model: each of its forms is its own.
 */
export const isIrregular = (
  regular: PersonTable | undefined,
  row: string,
  i: number,
  form: string,
) => regular?.[row]?.[i] !== form;

/**
 * The «я» form that «Словарь» shows for a verb with this table, as `content/tutor/forms.md` writes
 * it: «je vais», «ich freue mich». None for a regular form of a verb with no pronoun. None for a
 * French verb that starts with «h» and has no pronoun: the rules do not tell «je» from «j'».
 */
export function firstPersonForm(language: PersonCode, verb: string, table: PersonTable) {
  const first = table.present![0]!;
  if (!exists(first)) return undefined;
  const irregular = isIrregular(regularTable(language, verb, table), "present", 0, first);
  const plain = plainVerb(language, verb) === verb;
  if (plain && (!irregular || (language === "fr" && first.startsWith("h")))) return undefined;
  const form = language === "fr" ? french("je", first, false) : `ich ${first}`;
  return { form, irregular };
}

/** The helper of a table that does not name it, from the form of its past tense. */
function helperFromPast(language: PersonCode, table: PersonTable): string[] {
  const past = `${table.perfect?.find(exists) ?? ""}`;
  if (language !== "fr") return [];
  return /(?:^|\s|')(?:suis|es|est|sommes|êtes|sont) /.test(past) ? ["être"] : ["avoir"];
}

/** The names of the unknown cells: the row alone when it has no form at all. */
function unknownCells(language: PersonCode, table: PersonTable): string {
  const { persons, imperative, tenses, head } = PERSON_RULES[language];
  const rows: [string, string, string[]][] = [
    ...head.map(([label, row]): [string, string, string[]] => [row, label ?? row, []]),
    ...tenses.map(([row, name]): [string, string, string[]] => [
      row,
      name,
      row === "imperative" ? imperative : persons,
    ]),
  ];
  return rows
    .flatMap(([row, name, cells]) => {
      const forms = table[row];
      // A head row that the language does not have.
      if (!forms) return row === "aux" ? [] : [name];
      const unknown = forms.flatMap((form, i) => (form === null ? [cells[i] ?? ""] : []));
      if (!unknown.length) return [];
      return [unknown.length === forms.length ? name : `${name} (${unknown.join(", ")})`];
    })
    .join("; ");
}

/** The names of the cells of a stored set of forms that are in no tense. */
const PARTICIPLES: Record<PersonCode, Record<string, string>> = {
  fr: { gerund: "Participes (présent)", participle: "Participes (passé)" },
  de: { participle: "Partizip II" },
};

/** The cell of a stored set of forms where the sources differ, with the forms of both. */
function differing(language: PersonCode, { row, index, forms }: Difference): string {
  const { persons, imperative, tenses } = PERSON_RULES[language];
  // The stored imperative of German has «du» and «ihr» only: the rules make the other two.
  const cells = row !== "imperative" ? persons : language === "de" ? ["du", "ihr"] : imperative;
  const tense = tenses.find(([name]) => name === row)?.[1];
  const name = tense ? `${tense} (${cells[index]})` : PARTICIPLES[language][row];
  return `${name}: ${forms.map((form) => `«${form}»`).join(" и ")}`;
}

/**
 * The sets of forms of a verb, from the group file that holds its plain verb. A reflexive verb that
 * has no entry of its own takes the forms of the verb without its pronoun. Sets with the same forms
 * and the same doubt are one.
 */
export function personSets(language: PersonCode, verb: string, group: RowsGroup) {
  const base = plainVerb(language, verb);
  const entries: RowsEntry[] = Object.hasOwn(group, base) ? group[base]! : [];
  const sets = new Map<
    string,
    {
      meanings: string[];
      source: string;
      table: PersonTable;
      missing: string;
      differs: string;
      unsure?: ReturnType<typeof doubtOf>;
    }
  >();
  for (const { meanings, source, forms, aux: helpers = [], differs = [] } of entries) {
    const simple = Object.fromEntries(
      Object.entries(SIMPLE_ROWS[language]).map(([row, cells]) => [
        row,
        forms[row] ?? Array<Cell>(cells).fill(null),
      ]),
    );
    const table = tableOf(language, verb, simple, helpers);
    const unsure = doubtOf(language, verb, helpers);
    const key = JSON.stringify([table, unsure]);
    const known = sets.get(key);
    const cells = differs.map((difference) => differing(language, difference));
    const all = [...new Set([...(known?.differs.split("; ") ?? []), ...cells])];
    sets.set(key, {
      meanings: [...new Set([...(known?.meanings ?? []), ...meanings])],
      source: known?.source ?? source,
      table,
      missing: unknownCells(language, table),
      differs: all.filter(Boolean).join("; "),
      ...(unsure ? { unsure } : {}),
    });
  }
  const found = [...sets.values()];
  // With a doubt in each set none can be ready, so there is nothing to pick by the meaning.
  return found.every((set) => set.unsure) ? found.slice(0, 1) : found;
}
