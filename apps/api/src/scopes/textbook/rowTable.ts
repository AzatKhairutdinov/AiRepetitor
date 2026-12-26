// The row of forms and the cards of a Japanese or a Korean verb from its stored forms and fixed
// rules (ADR 0046, 0052). No model writes a form. The window «Спряжение» shows them as it shows an
// English verb. A form of the row that the regular model does not give is red (ADR 0048).
import { type Cell, NO_FORM, type RowsEntry, type RowsGroup } from "@airepetitor/formats/verbs";

export type RowCode = "ja" | "ko";

/** The rows of the table, with the names that the window shows. */
export const ROW_RULES: Record<
  RowCode,
  { row: Record<string, string>; cards: Record<string, string> }
> = {
  ja: {
    row: { dictionary: "辞書形", masu: "ます形", nai: "ない形", te: "て形", ta: "た形" },
    cards: {
      polite: "〜ます",
      politePast: "〜ました",
      negative: "〜ません",
      negativePast: "〜ませんでした",
      request: "〜てください",
      progressive: "〜ています",
    },
  },
  ko: {
    row: {
      dictionary: "기본형",
      polite: "-아/어요",
      politePast: "-았/었어요",
      futurePhrase: "-(으)ㄹ 거예요",
      go: "-고",
    },
    cards: {
      present: "현재",
      past: "과거",
      future: "미래",
      progressive: "진행 (-고 있어요)",
      negative: "부정 (안)",
      request: "부탁 (-(으)세요)",
    },
  },
};

export type RowTable = Record<string, Cell[]>;

// --- Japanese -----------------------------------------------------------------------------------

// The last kana of a godan verb, with the kana of its «ます», «ない», «て» and «た» forms.
const GODAN: Record<string, [masu: string, nai: string, te: string, ta: string]> = {
  う: ["い", "わ", "って", "った"],
  く: ["き", "か", "いて", "いた"],
  ぐ: ["ぎ", "が", "いで", "いだ"],
  す: ["し", "さ", "して", "した"],
  つ: ["ち", "た", "って", "った"],
  ぬ: ["に", "な", "んで", "んだ"],
  ぶ: ["び", "ば", "んで", "んだ"],
  む: ["み", "ま", "んで", "んだ"],
  る: ["り", "ら", "って", "った"],
};

/** The stem of «ます», the stem of «ない», the «て» form and the «た» form. */
function japaneseStems(verb: string, kind: string): [string, string, string, string] | undefined {
  if (kind === "vs" || kind === "vs-i") {
    if (!verb.endsWith("する")) return undefined;
    const before = verb.slice(0, -2);
    return [`${before}し`, `${before}し`, `${before}して`, `${before}した`];
  }
  if (kind === "vk") {
    const kana = verb.endsWith("くる");
    if (!kana && !verb.endsWith("来る")) return undefined;
    const before = verb.slice(0, kana ? -2 : -1);
    const [i, o] = kana ? ["き", "こ"] : ["", ""];
    return [before + i, before + o, `${before}${i}て`, `${before}${i}た`];
  }
  const start = verb.slice(0, -1);
  // «感ずる» takes its forms from «感じる».
  if (kind === "vz") {
    if (!verb.endsWith("ずる")) return undefined;
    const stem = `${verb.slice(0, -2)}じ`;
    return [stem, stem, `${stem}て`, `${stem}た`];
  }
  if (kind === "v1" || kind === "v1-s") return [start, start, `${start}て`, `${start}た`];
  const row = GODAN[verb.at(-1)!];
  if (!row) return undefined;
  let [masu, nai, te, ta] = row;
  if (kind === "v5k-s") [te, ta] = ["って", "った"];
  if (kind === "v5u-s") [te, ta] = ["うて", "うた"];
  if (kind === "v5aru") masu = "い";
  return [start + masu, start + nai, start + te, start + ta];
}

/** Verbs of a state: they take no request, and «ある» and «いる» no «ています». */
const NO_REQUEST = new Set([
  "ある",
  "有る",
  "在る",
  "いる",
  "居る",
  "できる",
  "出来る",
  "分かる",
  "わかる",
]);
const NO_PROGRESSIVE = new Set(["ある", "有る", "在る", "いる", "居る"]);

export function japaneseTable(verb: string, kind: string): RowTable | undefined {
  const stems = japaneseStems(verb, kind);
  if (!stems) return undefined;
  const [masu, nai, te, ta] = stems;
  return {
    class: [kind],
    dictionary: [verb],
    masu: [`${masu}ます`],
    // «ある» is «ない» in the negative.
    nai: [kind === "v5r-i" ? `${nai.slice(0, -2)}ない` : `${nai}ない`],
    te: [te],
    ta: [ta],
    polite: [`${masu}ます`],
    politePast: [`${masu}ました`],
    negative: [`${masu}ません`],
    negativePast: [`${masu}ませんでした`],
    request: [NO_REQUEST.has(verb) ? NO_FORM : `${te}ください`],
    progressive: [NO_PROGRESSIVE.has(verb) ? NO_FORM : `${te}います`],
  };
}

// --- Korean -------------------------------------------------------------------------------------

const FIRST = 0xac00;
/** The vowel and the final consonant of a Hangul syllable, by their numbers. */
function parts(syllable: string) {
  const at = syllable.codePointAt(0)! - FIRST;
  return { lead: Math.floor(at / 588), vowel: Math.floor((at % 588) / 28), final: at % 28 };
}
const syllable = (lead: number, vowel: number, final: number) =>
  String.fromCodePoint(FIRST + lead * 588 + vowel * 28 + final);
const [NONE, RIEUL, SS] = [0, 8, 20];
const [A, AE, YA, EO, E, YEO, O, WA, WAE, OE, U, WO, EU, I] = [
  0, 1, 2, 4, 5, 6, 8, 9, 10, 11, 13, 14, 18, 20,
];

/** The stem with «아» or «어» joined to it, as a regular verb does. */
function joined(stem: string): string {
  const start = stem.slice(0, -1);
  const last = stem.at(-1)!;
  if (last === "하") return `${start}해`;
  const { lead, vowel, final } = parts(last);
  const bright = [A, YA, O];
  // The vowel before decides for «ㅡ»: «바빠», «써».
  const by = vowel === EU && start ? parts(start.at(-1)!).vowel : vowel;
  const eo = bright.includes(by) ? "아" : "어";
  if (final !== NONE) return stem + eo;
  if ([A, EO, AE, E, YEO].includes(vowel)) return stem;
  const merged: Record<number, number> = {
    [O]: WA,
    [U]: WO,
    [OE]: WAE,
    [I]: YEO,
    [EU]: eo === "아" ? A : EO,
  };
  const next = merged[vowel];
  return next === undefined ? stem + eo : start + syllable(lead, next, NONE);
}

/** The syllable with another final consonant. */
function withFinal(text: string, final: number) {
  const { lead, vowel } = parts(text.at(-1)!);
  return text.slice(0, -1) + syllable(lead, vowel, final);
}

/** The forms of a verb that follows the rule; none for a word with no stem before «다». */
function regularKorean(verb: string): Record<string, string> | undefined {
  if (!/[가-힣]다$/.test(verb)) return undefined;
  const stem = verb.slice(0, -1);
  const { final } = parts(stem.at(-1)!);
  const present = joined(stem);
  // «ㄹ» drops before «세».
  const honorific = final === RIEUL ? withFinal(stem, NONE) : stem;
  return {
    polite: `${present}요`,
    // The joined stem ends with its vowel, so «ㅆ» goes under it.
    politePast: `${withFinal(present, SS)}어요`,
    future: final === NONE ? withFinal(stem, RIEUL) : final === RIEUL ? stem : `${stem}을`,
    go: `${stem}고`,
    request: final === NONE || final === RIEUL ? `${honorific}세요` : `${stem}으세요`,
  };
}

/** Verbs with no «안»: Korean says their opposite with another word. */
const NO_NEGATIVE = new Set(["알다", "모르다", "있다", "없다", "이다", "아니다"]);

/**
 * The table from the forms of the sources. `noun` is the noun of «N하다» or «N되다»: «안» stands
 * after it.
 */
export function koreanTable(verb: string, forms: Record<string, Cell[]>): RowTable {
  const [polite = null] = forms.polite ?? [];
  const [politePast = null] = forms.politePast ?? [];
  const [future = null] = forms.future ?? [];
  const [go = null] = forms.go ?? [];
  const [request = null] = forms.request ?? [];
  const noun = forms.noun?.[0];
  const phrase = (form: Cell, change: (form: string) => string) =>
    form === null || form === NO_FORM ? form : change(form);
  const futurePhrase = phrase(future, (form) => `${form} 거예요`);
  const negative = NO_NEGATIVE.has(verb)
    ? NO_FORM
    : phrase(polite, (form) =>
        noun && form.startsWith(noun)
          ? `${noun} 안 ${form.slice(noun.length).trim()}`
          : `안 ${form}`,
      );
  return {
    ...(noun ? { noun: [noun] } : {}),
    dictionary: [verb],
    polite: [polite],
    politePast: [politePast],
    futurePhrase: [futurePhrase],
    go: [go],
    present: [polite],
    past: [politePast],
    future: [futurePhrase],
    progressive: [NO_NEGATIVE.has(verb) ? NO_FORM : phrase(go, (form) => `${form} 있어요`)],
    negative: [negative],
    request: [request],
  };
}

/** The forms of «N하다» and «N되다» by their one rule, for a verb that the sources lack. */
function ruleEntry(verb: string): RowsEntry | undefined {
  const [, before, kind] = /^(.+)(하|되)다$/.exec(verb) ?? [];
  if (!before) return undefined;
  const [polite, past] = kind === "하" ? ["해", "했"] : ["돼", "됐"];
  return {
    meanings: [],
    source: "rules",
    forms: {
      // A verb that Wiktionary lacks, with two or more syllables before «하다», is made from a noun.
      ...(before.length > 1 ? { noun: [before] } : {}),
      polite: [`${before}${polite}요`],
      politePast: [`${before}${past}어요`],
      future: [`${before}${kind === "하" ? "할" : "될"}`],
      go: [`${before}${kind}고`],
      request: [`${before}${kind}세요`],
    },
  };
}

// --- Both ---------------------------------------------------------------------------------------

/** The table of the regular model, to mark the forms of the row that differ. */
export function regularRows(language: RowCode, verb: string, table: RowTable): RowTable {
  if (language === "ja") {
    const kind = table.class![0]!;
    // Another class is an exception: the model is the plain verb of the same ending.
    const model = ["v1", "v1-s", "vk", "vz"].includes(kind) ? "v1" : "v5r";
    return japaneseTable(verb, verb.endsWith("る") ? model : "v5k") ?? {};
  }
  const forms = regularKorean(verb);
  if (!forms) return {};
  return koreanTable(
    verb,
    Object.fromEntries(Object.entries(forms).map(([row, form]) => [row, [form]])),
  );
}

/** The names of the unknown forms; empty for a full table. */
const unknownRows = (language: RowCode, table: RowTable) =>
  Object.entries({ ...ROW_RULES[language].row, ...ROW_RULES[language].cards })
    .filter(([row]) => table[row]?.includes(null))
    .map(([, name]) => name)
    .join("; ");

/** The sets of forms of a verb, from the group file that holds it. */
export function rowSets(language: RowCode, verb: string, group: RowsGroup) {
  const own = Object.hasOwn(group, verb) ? group[verb]! : [];
  const rule = language === "ko" && !own.length ? ruleEntry(verb) : undefined;
  const sets = new Map<
    string,
    { meanings: string[]; source: string; table: RowTable; missing: string }
  >();
  for (const { meanings, source, forms } of rule ? [rule] : own) {
    const table =
      language === "ja" ? japaneseTable(verb, forms.class?.[0] ?? "") : koreanTable(verb, forms);
    if (!table) continue;
    const key = JSON.stringify(table);
    const known = sets.get(key);
    if (known) known.meanings = [...new Set([...known.meanings, ...meanings])];
    else sets.set(key, { meanings, source, table, missing: unknownRows(language, table) });
  }
  return [...sets.values()];
}
