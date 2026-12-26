// The table of an English verb from its stored sets of forms and fixed rules (ADR 0046, 0051). No
// model writes a form. The window «Спряжение» shows a row of forms and a card for each tense. The
// rules make each card from the row and the forms of «be», «have» and «will». A form of the row that
// the regular model does not give is red (ADR 0048).
import {
  type Cell,
  ENGLISH_FORMS,
  type EnglishForm,
  type EnglishGroup,
  NO_FORM,
} from "@airepetitor/formats/verbs";

/** The forms of the row of the window in its order. «base» is the verb itself. */
export const ROW_FORMS = {
  base: { name: "base form", note: "основа" },
  third: { name: "he/she/it", note: "he, she, it" },
  past: { name: "past", note: "вчера" },
  participle: { name: "past participle", note: "после have" },
  ing: { name: "-ing", note: "прямо сейчас" },
};

export type RowForm = keyof typeof ROW_FORMS;

/** The tenses that have a card, with their names, in the order of the window. */
export const CARDS = {
  presentSimple: "Present Simple",
  pastSimple: "Past Simple",
  presentContinuous: "Present Continuous",
  presentPerfect: "Present Perfect",
  futureSimple: "Future Simple",
  pastContinuous: "Past Continuous",
};

export type EnglishTable = Record<RowForm | keyof typeof CARDS, Cell[]>;

/** The cards whose forms start with an auxiliary. The window marks the verb after it only. */
const WITH_AUXILIARY: ReadonlySet<string> = new Set([
  "presentContinuous",
  "presentPerfect",
  "futureSimple",
  "pastContinuous",
]);

/** Where the marked verb starts in a form of a card: after «has» of «has gone». */
export const markFrom = (row: string, form: string) =>
  WITH_AUXILIARY.has(row) ? form.indexOf(" ") + 1 : 0;

/** «to go» of «Словарь» is the verb «go» of the sources. */
export const englishBase = (verb: string) => verb.replace(/^to /, "");

const exists = (form: Cell): form is string => form !== null && form !== NO_FORM;

/** A form after each auxiliary; a form that does not exist stays one. */
const after = (auxiliaries: readonly string[], form: Cell) =>
  auxiliaries.map((auxiliary) => (exists(form) ? `${auxiliary} ${form}` : form));

function tableOf(base: string, forms: Record<EnglishForm, Cell[]>): EnglishTable {
  const third = forms.third[0]!;
  const participle = forms.participle[0]!;
  const ing = forms.ing[0]!;
  return {
    base: [base],
    ...forms,
    presentSimple: base === "be" ? ["am", third, "are"] : [base, third],
    pastSimple: forms.past,
    presentContinuous: after(["am", "is", "are"], ing),
    presentPerfect: after(["have", "has"], participle),
    futureSimple: after(["will"], base),
    pastContinuous: after(["was", "were"], ing),
  };
}

/**
 * The table a verb has when it follows the rule. A change of spelling, as in «tries», «stopped» or
 * «making», does not follow it. The other words of «get up» stay after each form.
 */
export function regularTable(verb: string): EnglishTable {
  const base = englishBase(verb);
  const [first, ...words] = base.split(" ");
  const form = (text: string) => [[text, ...words].join(" ")];
  const past = form(`${first}${first!.endsWith("e") ? "d" : "ed"}`);
  return tableOf(base, {
    third: form(`${first}${/(?:[sxzo]|ch|sh)$/.test(first!) ? "es" : "s"}`),
    past,
    participle: past,
    ing: form(`${first}ing`),
  });
}

/**
 * A form of the row as the window and «Словарь» show it: «was / were» of «be». None for a form that
 * does not exist.
 */
export function rowForm(table: EnglishTable, regular: EnglishTable, row: RowForm) {
  const forms = table[row].filter(exists);
  if (!forms.length) return undefined;
  const irregular = table[row].some((form, i) => form !== regular[row][i]);
  return { form: forms.join(" / "), ...(irregular ? { irregular } : {}) };
}

/**
 * The past and the past participle that «Словарь» shows for a verb with this table: «went», «gone».
 * None when both follow the rule: there is nothing to learn by heart.
 */
export function principalParts(verb: string, table: EnglishTable) {
  const regular = regularTable(verb);
  const parts = (["past", "participle"] as const).flatMap(
    (row) => rowForm(table, regular, row) ?? [],
  );
  return parts.some((part) => part.irregular) ? parts : undefined;
}

/** The sets of forms of a verb, from the group file that holds it. */
export function englishSets(verb: string, group: EnglishGroup) {
  const base = englishBase(verb);
  return (Object.hasOwn(group, base) ? group[base]! : []).map(({ meanings, source, forms }) => ({
    meanings,
    source,
    table: tableOf(base, forms),
    missing: ENGLISH_FORMS.filter((form) => forms[form].includes(null))
      .map((form) => ROW_FORMS[form].name)
      .join("; "),
  }));
}
