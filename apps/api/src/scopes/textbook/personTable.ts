// The table by person of a French, German, Italian, Portuguese or Turkish verb from its stored sets
// of forms and fixed rules (ADR 0046, 0052). No model writes a form. The rules make the compound
// tenses with the helper verb and add the pronouns of a reflexive verb. A table is full only when
// each form that exists is there.
import {
  type Cell,
  NO_FORM,
  type RowsEntry,
  type RowsGroup,
  SIMPLE_ROWS,
} from "@airepetitor/formats/verbs";
import { turkishForms } from "@airepetitor/formats/turkish-verbs";

import { PERSON_MODELS } from "./personRegular.ts";

export type PersonCode = keyof typeof SIMPLE_ROWS;

/** The groups of the window, as of a Spanish verb. */
const GROUP_TITLES = ["Настоящее и прошедшее", "Будущее и условие", "Желание и просьба"];
const NOW = "что делаю сейчас или обычно";
const ONCE = "что сделал однажды в прошлом";
const OFTEN = "что делал раньше, часто";
const BEFORE = "что случилось ещё раньше";
const DONE = "что уже сделал, и это важно сейчас";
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
  it: {
    persons: ["io", "tu", "lui / lei", "noi", "voi", "loro"],
    imperative: ["tu", "Lei", "noi", "voi", "Loro"],
    tenses: [
      ["present", "Presente", NOW, 0],
      ["perfect", "Passato prossimo", DONE, 0],
      ["imperfect", "Imperfetto", OFTEN, 0],
      ["preterite", "Passato remoto", "что сделал давно, в рассказе", 0],
      ["pluperfect", "Trapassato prossimo", BEFORE, 0],
      ["future", "Futuro semplice", WILL, 1],
      ["conditional", "Condizionale presente", WOULD, 1],
      ["subjunctivePresent", "Congiuntivo presente", WISH, 2],
      ["subjunctiveImperfect", "Congiuntivo imperfetto", "после «хотел, чтобы…»", 2],
      ["imperative", "Imperativo", ASK, 2],
    ],
    head: [
      ["Gerundio", "gerund"],
      ["Participio", "participle"],
    ],
  },
  pt: {
    persons: ["eu", "tu", "ele / ela", "nós", "vós", "eles / elas"],
    imperative: ["tu", "você", "nós", "vós", "vocês"],
    tenses: [
      ["present", "Presente", NOW, 0],
      ["preterite", "Pretérito perfeito", ONCE, 0],
      ["imperfect", "Pretérito imperfeito", OFTEN, 0],
      ["pluperfect", "Pretérito mais-que-perfeito composto", BEFORE, 0],
      ["future", "Futuro do presente", WILL, 1],
      ["conditional", "Futuro do pretérito", WOULD, 1],
      ["subjunctivePresent", "Presente do subjuntivo", WISH, 2],
      ["subjunctiveImperfect", "Imperfeito do subjuntivo", "после «хотел, чтобы…»", 2],
      ["subjunctiveFuture", "Futuro do subjuntivo", "после «если» и «когда» о будущем", 2],
      ["imperative", "Imperativo", ASK, 2],
    ],
    head: [
      ["Gerúndio", "gerund"],
      ["Particípio", "participle"],
    ],
  },
  tr: {
    persons: ["ben", "sen", "o", "biz", "siz", "onlar"],
    imperative: ["sen", "o", "siz", "onlar"],
    tenses: [
      ["present", "Şimdiki zaman", "что делаю сейчас", 0],
      ["aorist", "Geniş zaman", "что делаю обычно", 0],
      ["preterite", "Görülen geçmiş zaman", "что сделал: видел сам", 0],
      ["inferred", "Öğrenilen geçmiş zaman", "что сделал: знаю от других", 0],
      ["future", "Gelecek zaman", WILL, 1],
      ["conditional", "Dilek-şart kipi", "«если бы сделал»", 1],
      ["necessitative", "Gereklilik kipi", "что нужно сделать", 2],
      ["imperative", "Emir kipi", ASK, 2],
    ],
    head: [[undefined, "infinitive"]],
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
  it: {
    avere: {
      perfect: "ho,hai,ha,abbiamo,avete,hanno",
      pluperfect: "avevo,avevi,aveva,avevamo,avevate,avevano",
    },
    essere: {
      perfect: "sono,sei,è,siamo,siete,sono",
      pluperfect: "ero,eri,era,eravamo,eravate,erano",
    },
  },
  pt: {
    ter: { pluperfect: "tinha,tinhas,tinha,tínhamos,tínheis,tinham" },
  },
} as Record<PersonCode, Record<string, Record<string, string>> | undefined>;
const WERDEN = ["werde", "wirst", "wird", "werden", "werdet", "werden"];

/** The French verbs that take «être», as the grammar books list them. */
const ETRE = new Set(
  "aller advenir arriver décéder descendre devenir entrer intervenir monter mourir naître partir parvenir passer redescendre redevenir remonter renaître rentrer repartir ressortir rester retomber retourner revenir sortir survenir tomber venir".split(
    " ",
  ),
);
/** Verbs that name both helpers and that learners use with «haben» first. */
const HABEN = new Set(["stehen", "sitzen", "liegen", "tanzen"]);
/** German verbs whose pronoun can be «mir»: the word alone does not tell, so they get no table. */
const DATIVE = new Set(
  "ansehen anschauen anhören aneignen denken einbilden holen kaufen leisten merken überlegen vornehmen vorstellen wünschen".split(
    " ",
  ),
);

/** The helper verb of the past tenses of a verb, from the ones that its source names. */
function helperOf(language: PersonCode, verb: string, aux: string[], reflexive: boolean) {
  if (language === "pt") return "ter";
  if (language === "fr")
    return reflexive || (aux.includes("être") && (ETRE.has(verb) || !aux.includes("avoir")))
      ? "être"
      : "avoir";
  if (language === "it") return reflexive || aux.includes("essere") ? "essere" : "avere";
  if (language === "de")
    return !reflexive && aux.includes("sein") && !(aux.includes("haben") && HABEN.has(verb))
      ? "sein"
      : "haben";
  return "";
}

/** The verb without its reflexive pronoun; a Turkish reflexive verb is a verb of its own. */
export function plainVerb(language: PersonCode, verb: string): string {
  switch (language) {
    case "fr":
      return verb.replace(/^(?:se |s'|s’)/, "");
    case "de":
      return verb.replace(/^sich /, "");
    case "it":
      return verb.replace(/([aei])rsi$/, "$1re").replace(/([ou])rsi$/, "$1rre");
    case "pt":
      return verb.replace(/-se$/, "");
    default:
      return verb;
  }
}

const exists = (form: Cell): form is string => form !== null && form !== NO_FORM;
const each = (forms: Cell[], change: (form: string, i: number) => string) =>
  forms.map((form, i) => (exists(form) ? change(form, i) : form));

/** The pronoun goes after the first word of a German form: «freue mich», «habe mich gefreut». */
const insert = (form: string, word: string) => {
  const [first, ...rest] = form.split(" ");
  return [first, word, ...rest].join(" ");
};

const PRONOUNS = {
  fr: ["me", "te", "se", "nous", "vous", "se"],
  de: ["mich", "dich", "sich", "uns", "euch", "sich"],
  it: ["mi", "ti", "si", "ci", "vi", "si"],
  pt: ["me", "te", "se", "nos", "vos", "se"],
};

/** The French pronoun before a form: «t'es», «m'habille»; «h» only for a verb that has «s'». */
function french(pronoun: string, form: string, mute: boolean) {
  const vowel = /^[aàâeéèêiîoôuù]/.test(form) || (mute && form.startsWith("h"));
  return vowel && pronoun.endsWith("e") ? `${pronoun.slice(0, -1)}'${form}` : `${pronoun} ${form}`;
}

/** The imperative of a reflexive verb, whose pronoun follows the form. */
function reflexiveImperative(language: PersonCode, forms: Cell[]): Cell[] {
  return each(forms, (form, i) => {
    if (language === "fr") return `${form}-${["toi", "nous", "vous"][i]}`;
    if (language === "pt")
      return `${i === 2 ? form.replace(/s$/, "") : form}-${["te", "se", "nos", "vos", "se"][i]}`;
    if (language === "de") return `${form} ${["dich", "uns", "euch", "sich"][i]}`;
    // Italian: «lavati», «si lavi», «laviamoci»; «va'» gives «vatti».
    if (i === 1 || i === 4) return `si ${form}`;
    const pronoun = ["ti", "", "ci", "vi"][i]!;
    return /['’]$/.test(form) ? `${form.slice(0, -1)}${pronoun[0]}${pronoun}` : form + pronoun;
  });
}

/** The whole table of a verb from its simple tenses. */
export function tableOf(
  language: PersonCode,
  verb: string,
  simple: Record<string, Cell[]>,
  aux: string[],
): PersonTable {
  const base = plainVerb(language, verb);
  const reflexive = base !== verb;
  const helper = helperOf(language, base, aux, reflexive);
  const table: PersonTable = { ...simple };
  const participle = simple.participle?.[0] ?? null;
  // A person that the verb has no simple form of, as «je» of «falloir», has no compound one.
  const has = (i: number) =>
    simple.present![i] !== NO_FORM || (simple.imperfect ?? simple.preterite)![i] !== NO_FORM;
  for (const [row, list] of Object.entries(HELPERS[language]?.[helper] ?? {}))
    table[row] = list.split(",").map((auxiliary, i) => {
      if (!has(i)) return NO_FORM;
      if (!exists(participle)) return participle;
      // With «être» and «essere» the participle of a plural person is plural.
      const agreed =
        i < 3
          ? participle
          : helper === "être" && !/[sx]$/.test(participle)
            ? `${participle}s`
            : helper === "essere"
              ? participle.replace(/o$/, "i")
              : participle;
      return `${auxiliary} ${agreed}`;
    });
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
    table.imperative = [du, polite(3, "wir"), ihr, polite(5, "Sie")];
  }
  if (language === "tr") table.infinitive = [verb];
  else if (language === "de") table.aux = [helper];
  if (!reflexive || language === "tr") return table;

  const pronouns = PRONOUNS[language];
  const mute = /^s['’]/.test(verb);
  const before = (form: string, i: number) =>
    // «freue mich», and in Brazil «tinha me levantado».
    language === "de" || (language === "pt" && form.includes(" "))
      ? insert(form, pronouns[i]!)
      : language === "fr"
        ? french(pronouns[i]!, form, mute)
        : `${pronouns[i]} ${form}`;
  for (const [row, forms] of Object.entries(table)) {
    if (["participle", "gerund", "aux", "imperative"].includes(row)) continue;
    table[row] = each(forms, before);
  }
  table.imperative = reflexiveImperative(language, table.imperative!);
  if (table.gerund)
    table.gerund = each(table.gerund, (form) =>
      language === "fr" ? french("se", form, mute) : language === "it" ? `${form}si` : `${form}-se`,
    );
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
  return tableOf(language, verb, model, table.aux ?? helperFromPast(language, table));
}

/** The helper of a table that does not name it, from the form of its past tense. */
function helperFromPast(language: PersonCode, table: PersonTable): string[] {
  const past = `${table.perfect?.find(exists) ?? ""}`;
  if (language === "fr")
    return /(?:^|\s|')(?:suis|es|est|sommes|êtes|sont) /.test(past) ? ["être"] : ["avoir"];
  if (language === "it")
    return /(?:^|\s)(?:sono|sei|è|siamo|siete) /.test(past) ? ["essere"] : ["avere"];
  return [];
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

/**
 * The sets of forms of a verb, from the group file that holds its plain verb. A reflexive verb that
 * has no entry of its own takes the forms of the verb without its pronoun. Sets with the same forms
 * are one.
 */
export function personSets(language: PersonCode, verb: string, group: RowsGroup) {
  const base = plainVerb(language, verb);
  if (language === "de" && base !== verb && DATIVE.has(base)) return [];
  const own: RowsEntry[] = Object.hasOwn(group, base) ? group[base]! : [];
  // A Turkish verb that no source has follows the rules (ADR 0046).
  const rules = language === "tr" && !own.length ? turkishForms(base) : undefined;
  const entries = rules ? [{ meanings: [], source: "rules", forms: rules }] : own;
  const sets = new Map<
    string,
    { meanings: string[]; source: string; table: PersonTable; missing: string }
  >();
  for (const { meanings, source, forms, aux: helpers = [] } of entries) {
    const simple = Object.fromEntries(
      Object.entries(SIMPLE_ROWS[language]).map(([row, cells]) => [
        row,
        forms[row] ?? Array<Cell>(cells).fill(null),
      ]),
    );
    const table = tableOf(language, verb, simple, helpers);
    const key = JSON.stringify(table);
    const known = sets.get(key);
    if (known) known.meanings = [...new Set([...known.meanings, ...meanings])];
    else sets.set(key, { meanings, source, table, missing: unknownCells(language, table) });
  }
  return [...sets.values()];
}
