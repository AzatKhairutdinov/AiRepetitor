// The forms of a Turkish verb by fixed rules (ADR 0046, 0052). The build command fills with them the
// forms that the sources lack. The app marks a form that differs from the rule with no exception.
import { NO_FORM } from "./verbs.ts";

const VOWELS = "aeıioöuü";
/** The one-syllable stems whose aorist ends in «-ır» instead of «-ar»: «gelir», «alır». */
const AORIST_I = new Set("al bil bul dur gel gör kal ol öl ver vur var san".split(" "));
/** Verbs whose «t» becomes «d» before a vowel; the ones with «etmek» are written as one word. */
const SOFTENED =
  /^(?:git|tat|güt|et|affet|kaybet|hisset|reddet|zannet|seyret|bahset|emret|keşfet|fethet|hapset|sabret|şükret|defet|azmet|terket|kaydet|mahvet|sarfet|hallet|akdet|feshet|zikret)$/;

const lastVowel = (word: string) => [...word].findLast((c) => VOWELS.includes(c)) ?? "e";
/** «a» or «e», by the last vowel. */
const open = (word: string) => ("aıou".includes(lastVowel(word)) ? "a" : "e");
/** «ı», «i», «u» or «ü», by the last vowel. */
function close(word: string) {
  const v = lastVowel(word);
  return "aı".includes(v) ? "ı" : "ei".includes(v) ? "i" : "ou".includes(v) ? "u" : "ü";
}
const endsInVowel = (word: string) => VOWELS.includes(word.at(-1)!);

/** A tense that starts with a consonant: the endings of the persons follow its last vowel. */
function predicative(base: string) {
  const i = close(base);
  const plural = `l${open(base)}r`;
  const vowelEnd = endsInVowel(base);
  const y = vowelEnd ? "y" : "";
  return [
    `${base}${y}${i}m`,
    `${base}s${i}n`,
    base,
    `${base}${y}${i}z`,
    `${base}s${i}n${i}z`,
    `${base}${plural}`,
  ];
}

/** The past and the conditional: «-m, -n, -, -k, -niz, -ler». */
function short(base: string) {
  const i = close(base);
  return ["m", "n", "", "k", `n${i}z`, `l${open(base)}r`].map((ending) => base + ending);
}

/**
 * The simple rows of the table of a verb on «-mak» or «-mek»; undefined for another word. Only the
 * last word changes. With `exceptions` off, the forms are those of the rule alone.
 */
export function turkishForms(
  verb: string,
  { exceptions = true }: { exceptions?: boolean } = {},
): Record<string, string[]> | undefined {
  const words = verb.split(" ");
  const last = words.pop()!;
  if (!/m[ae]k$/.test(last)) return undefined;
  const stem = last.slice(0, -3);
  if (![...stem].some((c) => VOWELS.includes(c))) return undefined;
  const softened = exceptions && SOFTENED.test(stem) ? `${stem.slice(0, -1)}d` : stem;
  // «demek» and «yemek»: «diyor», «yiyecek».
  const narrow = exceptions && (stem === "de" || stem === "ye") ? `${stem[0]}i` : undefined;
  const a = open(stem);
  const i = close(stem);

  const continuous = narrow
    ? `${narrow}yor`
    : /[ae]$/.test(stem)
      ? `${stem.slice(0, -1)}${close(stem.slice(0, -1) || stem)}yor`
      : endsInVowel(stem)
        ? `${stem}yor`
        : `${softened}${i}yor`;
  const syllables = [...stem].filter((c) => VOWELS.includes(c)).length;
  const high = exceptions
    ? AORIST_I.has(stem) || (syllables > 1 && !SOFTENED.test(stem) && stem !== "vazgeç")
    : syllables > 1;
  const aorist = endsInVowel(stem) ? `${stem}r` : `${softened}${high ? i : a}r`;
  const voiceless = "fstkçşhp".includes(stem.at(-1)!);
  const past = `${stem}${voiceless ? "t" : "d"}${i}`;
  const future = `${narrow ?? softened}${endsInVowel(stem) ? "y" : ""}${a}c${a}`;
  const you = `${narrow ?? softened}${endsInVowel(stem) ? "y" : ""}${close(narrow ?? stem)}n`;

  const rows: Record<string, string[]> = {
    present: predicative(continuous),
    aorist: predicative(aorist),
    preterite: short(past),
    inferred: predicative(`${stem}m${i}ş`),
    future: [
      `${future}ğ${close(future)}m`,
      `${future}ks${close(future)}n`,
      `${future}k`,
      `${future}ğ${close(future)}z`,
      `${future}ks${close(future)}n${close(future)}z`,
      `${future}kl${a}r`,
    ],
    necessitative: predicative(`${stem}m${a}l${a === "a" ? "ı" : "i"}`),
    conditional: short(`${stem}s${a}`),
    imperative: [stem, `${stem}s${i}n`, you, `${stem}s${i}nl${a}r`],
  };
  const before = words.length ? `${words.join(" ")} ` : "";
  return Object.fromEntries(
    Object.entries(rows).map(([row, forms]) => [
      row,
      forms.map((form) => (form === NO_FORM ? form : before + form)),
    ]),
  );
}
