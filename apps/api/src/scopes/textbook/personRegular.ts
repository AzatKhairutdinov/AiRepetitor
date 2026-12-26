// The regular model of French and German verbs: the simple tenses that
// a verb has when it follows the rule (ADR 0056). The window marks a form that differs from it in
// red (ADR 0052). These forms are never shown.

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
  const kind = verb.endsWith("er")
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

/** A stem that takes an «e» before an ending: «du atmest», «du rechnest», but «du kommst». */
export const NEEDS_E = /(?:[td]|(?:ch|[^aeiouäöürlhmn])[mn])$/;

/** A separable prefix stands at the end of the forms of the present, as «auf» of «stehe auf». */
function german(verb: string, table: Rows): Rows | undefined {
  const prefix = table.present?.[0]?.split(" ")[1] ?? "";
  const base = verb.slice(prefix.length);
  if (!base.endsWith("n")) return undefined;
  const stem = base.slice(0, base.endsWith("en") ? -2 : -1);
  const e = NEEDS_E.test(stem) ? "e" : "";
  const du = /[sßzx]$/.test(stem) ? "t" : `${e}st`;
  const eln = base.endsWith("eln");
  const ich = eln ? `${stem.slice(0, -2)}le` : `${stem}e`;
  const plural = base;
  const past = `${stem}${e}te`;
  const ge = INSEPARABLE.test(base) || base.endsWith("ieren") ? "" : "ge";
  const after = (forms: string[]) => forms.map((form) => (prefix ? `${form} ${prefix}` : form));
  const preterite = after([past, `${past}st`, past, `${past}n`, `${past}t`, `${past}n`]);
  return {
    participle: [`${prefix}${ge}${stem}${e}t`],
    present: after([ich, stem + du, `${stem}${e}t`, plural, `${stem}${e}t`, plural]),
    preterite,
    conditional: preterite,
    // «sammle», as the «ich» form.
    imperative: after([eln ? ich : stem + e, `${stem}${e}t`]),
  };
}

/** The simple tenses of the model of `verb`; `table` tells which of two models it takes. */
export const PERSON_MODELS = {
  fr: french,
  de: german,
};
