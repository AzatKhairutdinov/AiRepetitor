// The regular model of French, German, Italian, Portuguese and Turkish verbs: the simple tenses that
// a verb has when it follows the rule (ADR 0052). The window marks a form that differs from it in
// red (ADR 0048). These forms are never shown.
import { turkishForms } from "@airepetitor/formats/turkish-verbs";

type Rows = Record<string, string[]>;

/** The endings of the rows, each after `stem`; a row is one text with its endings by commas. */
const endings = (rows: Record<string, [stem: string, list: string]>): Rows =>
  Object.fromEntries(
    Object.entries(rows).map(([row, [stem, list]]) => [
      row,
      list.split(",").map((ending) => stem + ending),
    ]),
  );

function french(verb: string): Rows | undefined {
  const stem = verb.slice(0, -2);
  const kind = /er$/.test(verb)
    ? "er"
    : /(?<!o)ir$/.test(verb)
      ? "ir"
      : /(?<!oi)re$/.test(verb)
        ? "re"
        : "";
  if (!kind) return undefined;
  const iss = kind === "ir" ? "iss" : "";
  const future = kind === "re" ? verb.slice(0, -1) : verb;
  return endings({
    gerund: [stem, `${iss}ant`],
    participle: [stem, { er: "é", ir: "i", re: "u" }[kind]!],
    present: [
      stem,
      { er: "e,es,e,ons,ez,ent", ir: "is,is,it,issons,issez,issent", re: "s,s,,ons,ez,ent" }[kind]!,
    ],
    imperfect: [stem + iss, "ais,ais,ait,ions,iez,aient"],
    future: [future, "ai,as,a,ons,ez,ont"],
    conditional: [future, "ais,ais,ait,ions,iez,aient"],
    subjunctivePresent: [stem + iss, "e,es,e,ions,iez,ent"],
    imperative: [stem, { er: "e,ons,ez", ir: "is,issons,issez", re: "s,ons,ez" }[kind]!],
  });
}

/** Prefixes with no «ge-» in the past participle. */
const INSEPARABLE = /^(?:be|ge|er|ver|zer|ent|emp|miss)(?=.{3,}n$)/;

/** A separable prefix stands at the end of the forms of the present, as «auf» of «stehe auf». */
function german(verb: string, table: Rows): Rows | undefined {
  const prefix = table.present?.[0]?.split(" ")[1] ?? "";
  const base = verb.slice(prefix.length);
  if (!/n$/.test(base)) return undefined;
  const stem = base.slice(0, /en$/.test(base) ? -2 : -1);
  const e = /(?:[td]|[^aeiouäöürlh][mn])$/.test(stem) ? "e" : "";
  const du = /[sßzx]$/.test(stem) ? "t" : `${e}st`;
  const ich = /el$/.test(stem) ? `${stem.slice(0, -2)}le` : `${stem}e`;
  const plural = base;
  const past = `${stem}${e}te`;
  const ge = INSEPARABLE.test(base) || /ieren$/.test(base) ? "" : "ge";
  const after = (forms: string[]) => forms.map((form) => (prefix ? `${form} ${prefix}` : form));
  const preterite = after([past, `${past}st`, past, `${past}n`, `${past}t`, `${past}n`]);
  return {
    participle: [`${prefix}${ge}${stem}${e}t`],
    present: after([ich, stem + du, `${stem}${e}t`, plural, `${stem}${e}t`, plural]),
    preterite,
    conditional: preterite,
    imperative: after([stem + e, `${stem}${e}t`]),
  };
}

function italian(verb: string, table: Rows): Rows | undefined {
  const kind = /(are|ere|ire)$/.exec(verb)?.[1];
  if (!kind) return undefined;
  const stem = verb.slice(0, -3);
  // The spelling rules of «cercare», «pagare» and «mangiare» are part of the model.
  const join = (ending: string) => {
    if (kind !== "are") return stem + ending;
    if (/[cg]$/.test(stem) && /^[eiè]/.test(ending)) return `${stem}h${ending}`;
    if (/i$/.test(stem) && /^[ei]/.test(ending)) return stem.slice(0, -1) + ending;
    return stem + ending;
  };
  const isc = kind === "ire" && table.present?.[0]?.endsWith("isco");
  const rows: Record<string, string> = {
    are: "ando|ato|o,i,a,iamo,ate,ano|avo,avi,ava,avamo,avate,avano|ai,asti,ò,ammo,aste,arono|er|i,i,i,iamo,iate,ino|assi,assi,asse,assimo,aste,assero|a,i,iamo,ate,ino",
    ere: "endo|uto|o,i,e,iamo,ete,ono|evo,evi,eva,evamo,evate,evano|ei,esti,é,emmo,este,erono|er|a,a,a,iamo,iate,ano|essi,essi,esse,essimo,este,essero|i,a,iamo,ete,ano",
    ire: isc
      ? "endo|ito|isco,isci,isce,iamo,ite,iscono|ivo,ivi,iva,ivamo,ivate,ivano|ii,isti,ì,immo,iste,irono|ir|isca,isca,isca,iamo,iate,iscano|issi,issi,isse,issimo,iste,issero|isci,isca,iamo,ite,iscano"
      : "endo|ito|o,i,e,iamo,ite,ono|ivo,ivi,iva,ivamo,ivate,ivano|ii,isti,ì,immo,iste,irono|ir|a,a,a,iamo,iate,ano|issi,issi,isse,issimo,iste,issero|i,a,iamo,ite,ano",
  };
  const [gerund, participle, present, imperfect, preterite, future, subjunctive, past, imperative] =
    rows[kind]!.split("|").map((list) => list.split(","));
  const all = (list: string[]) => list.map(join);
  const withFuture = (list: string) => all(list.split(",").map((ending) => future![0]! + ending));
  return {
    gerund: all(gerund!),
    participle: all(participle!),
    present: all(present!),
    imperfect: all(imperfect!),
    preterite: all(preterite!),
    future: withFuture("ò,ai,à,emo,ete,anno"),
    conditional: withFuture("ei,esti,ebbe,emmo,este,ebbero"),
    subjunctivePresent: all(subjunctive!),
    subjunctiveImperfect: all(past!),
    imperative: all(imperative!),
  };
}

const PORTUGUESE: Record<string, string> = {
  ar: "ando|ado|o,as,a,amos,ais,am|ei,aste,ou,amos,astes,aram|ava,avas,ava,ávamos,áveis,avam|e,es,e,emos,eis,em|asse,asses,asse,ássemos,ásseis,assem|a,e,emos,ai,em",
  er: "endo|ido|o,es,e,emos,eis,em|i,este,eu,emos,estes,eram|ia,ias,ia,íamos,íeis,iam|a,as,a,amos,ais,am|esse,esses,esse,êssemos,êsseis,essem|e,a,amos,ei,am",
  ir: "indo|ido|o,es,e,imos,is,em|i,iste,iu,imos,istes,iram|ia,ias,ia,íamos,íeis,iam|a,as,a,amos,ais,am|isse,isses,isse,íssemos,ísseis,issem|e,a,amos,i,am",
};

function portuguese(verb: string): Rows | undefined {
  const kind = verb.slice(-2);
  const list = PORTUGUESE[kind];
  if (!list) return undefined;
  const stem = verb.slice(0, -2);
  const [gerund, participle, present, preterite, imperfect, subjunctive, past, imperative] = list
    .split("|")
    .map((row) => row.split(",").map((ending) => stem + ending));
  const after = (row: string) => row.split(",").map((ending) => verb + ending);
  return {
    gerund: gerund!,
    participle: participle!,
    present: present!,
    preterite: preterite!,
    imperfect: imperfect!,
    future: after("ei,ás,á,emos,eis,ão"),
    conditional: after("ia,ias,ia,íamos,íeis,iam"),
    subjunctivePresent: subjunctive!,
    subjunctiveImperfect: past!,
    subjunctiveFuture: after(",es,,mos,des,em"),
    imperative: imperative!,
  };
}

/** The simple tenses of the model of `verb`; `table` tells which of two models it takes. */
export const PERSON_MODELS = {
  fr: french,
  de: german,
  it: italian,
  pt: portuguese,
  tr: (verb: string) => turkishForms(verb, { exceptions: false }),
};
