// The regular model of a Spanish verb: the forms that its ending gives when the verb follows the rule
// (ADR 0048). A stored form that differs does not follow the rule, by its spelling («busqué») or by
// its stress («envío»), and the window «Спряжение» shows it in red.
import type { SourceEntry, VerbCells } from "@airepetitor/formats/verbs";

const AR = {
  gerund: "ando",
  participle: "ado",
  present: ["o", "as", "a", "amos", "áis", "an"],
  preterite: ["é", "aste", "ó", "amos", "asteis", "aron"],
  imperfect: ["aba", "abas", "aba", "ábamos", "abais", "aban"],
  subjunctivePresent: ["e", "es", "e", "emos", "éis", "en"],
  subjunctiveImperfect: ["ara", "aras", "ara", "áramos", "arais", "aran"],
  // The imperative for «vosotros», then the endings before the pronoun of a verb with «se».
  vosotros: "ad",
  joinedGerund: "ándo",
  joinedNosotros: "émonos",
  joinedVosotros: "aos",
};

const ER: typeof AR = {
  gerund: "iendo",
  participle: "ido",
  present: ["o", "es", "e", "emos", "éis", "en"],
  preterite: ["í", "iste", "ió", "imos", "isteis", "ieron"],
  imperfect: ["ía", "ías", "ía", "íamos", "íais", "ían"],
  subjunctivePresent: ["a", "as", "a", "amos", "áis", "an"],
  subjunctiveImperfect: ["iera", "ieras", "iera", "iéramos", "ierais", "ieran"],
  vosotros: "ed",
  joinedGerund: "iéndo",
  joinedNosotros: "ámonos",
  joinedVosotros: "eos",
};

const IR: typeof AR = {
  ...ER,
  present: ["o", "es", "e", "imos", "ís", "en"],
  vosotros: "id",
  joinedVosotros: "íos",
};

// After the whole infinitive, the same for each verb.
const FUTURE = ["é", "ás", "á", "emos", "éis", "án"];
const CONDITIONAL = ["ía", "ías", "ía", "íamos", "íais", "ían"];

const ACUTE: Record<string, string> = { a: "á", e: "é", i: "í", o: "ó", u: "ú" };

const withoutAccents = (text: string) => text.normalize("NFD").replaceAll("́", "").normalize("NFC");

/** Two vowels side by side that make two syllables, as in «reí» and «creo». */
const HIATUS = /[aeoáéó]{2}|[íú][aeoáéó]|[aeoáéó][íú]/;

/** A form of one syllable takes no accent: «vio», «veis». */
function spelled(form: string): string {
  const oneSyllable = form.match(/[aeiouáéíóúü]+/g)?.length === 1 && !HIATUS.test(form);
  return oneSyllable ? withoutAccents(form) : form;
}

/** The stem with an accent on its stressed vowel, for a form that a pronoun makes longer. */
function stressed(stem: string): string {
  // An «i» or «u» at the end of the stem joins the vowel of the ending: «cambi-a», «averigu-a».
  const core = stem.replace(/[iu]$/, "");
  const vowels = /[aeiou]+(?=[^aeiou]*$)/.exec(/[aeiou]/.test(core) ? core : stem);
  if (!vowels) return stem;
  const open = vowels[0].search(/[aeo]/);
  const at = vowels.index + (open < 0 ? vowels[0].length - 1 : open);
  return stem.slice(0, at) + ACUTE[stem[at]!] + stem.slice(at + 1);
}

/**
 * The regular forms of an infinitive with no «se», such as «conducir» or «dar cuenta», with the
 * forms that carry the pronoun at their end. None for a word that is not an infinitive.
 */
export function regularForms(verb: string): Pick<SourceEntry, "cells" | "joined"> | undefined {
  const [infinitive, ...words] = verb.split(" ");
  const ending = /(ar|er|ir|ír)$/.exec(infinitive!)?.[1];
  if (!ending) return undefined;
  const stem = infinitive!.slice(0, -ending.length);
  const model = ending === "ar" ? AR : ending === "er" ? ER : IR;
  // The words after the infinitive stay after each form.
  const rest = words.map((word) => ` ${word}`).join("");
  const form = (text: string) => spelled(text) + rest;
  const after = (base: string, endings: readonly string[]) => endings.map((e) => form(base + e));
  const present = after(stem, model.present);
  const subjunctive = after(stem, model.subjunctivePresent);
  const whole = withoutAccents(infinitive!);
  const cells: VerbCells = {
    gerund: [form(stem + model.gerund)],
    participle: [form(stem + model.participle)],
    present,
    preterite: after(stem, model.preterite),
    imperfect: after(stem, model.imperfect),
    future: after(whole, FUTURE),
    conditional: after(whole, CONDITIONAL),
    subjunctivePresent: subjunctive,
    subjunctiveImperfect: after(stem, model.subjunctiveImperfect),
    imperative: [
      present[2]!,
      subjunctive[2]!,
      subjunctive[3]!,
      form(stem + model.vosotros),
      subjunctive[5]!,
    ],
  };
  const stressedStem = stressed(stem);
  const joined = {
    gerund: [`${stem}${model.joinedGerund}se${rest}`],
    imperative: [
      `${stressedStem}${model.present[2]}te`,
      `${stressedStem}${model.subjunctivePresent[2]}se`,
      `${stem}${model.joinedNosotros}`,
      `${stem}${model.joinedVosotros}`,
      `${stressedStem}${model.subjunctivePresent[5]}se`,
    ].map((text) => text + rest),
  };
  return { cells, joined };
}
