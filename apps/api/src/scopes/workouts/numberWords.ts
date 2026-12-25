// The numbers from 0 to 9999 in words, in the six learned languages. A speech model writes a number
// in digits or in words as it likes, so the check of «Переведите вслух» asks whether some words say
// the number of some digits. Code writes out every way to say that number and compares: it never
// reads a number into words that do not say one.

/** Every way to say each part of a list: «a» and «b», then «c», gives «a c» and «b c». */
const join = (...parts: readonly (readonly string[])[]): string[] =>
  parts.reduce<string[]>(
    (all, part) => all.flatMap((a) => part.map((b) => (a ? `${a} ${b}` : b))),
    [""],
  );

/** «uno|un|una dos» → `[["uno", "un", "una"], ["dos"]]`. */
const table = (words: string): string[][] => words.split(" ").map((w) => w.split("|"));

interface Grammar {
  /** A word that can stand inside a number and adds nothing to it. */
  filler: string;
  /** 0 to 99. */
  small: (n: number) => string[];
  /** `h` hundreds, 1 to 9; `more` says that a smaller part follows. */
  hundreds: (h: number, more: boolean) => string[];
  /** `t` thousands, 1 to 9. */
  thousands: (t: number) => string[];
  /** Other ways to say a number from 1100: by its hundreds, or as a year. */
  other?: (n: number) => string[];
}

/** Numbers like «nineteen hundred ninety»: the hundreds counted past nine. */
const byHundreds = (n: number, small: Grammar["small"], hundred: string): string[] => {
  const high = Math.floor(n / 100);
  const low = n % 100;
  if (n < 1100 || high % 10 === 0) return [];
  return join(small(high), [hundred], low ? small(low) : [""]);
};

// Spanish
const ES_SMALL = table(
  "cero uno|un|una dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce " +
    "quince dieciseis diecisiete dieciocho diecinueve veinte veintiuno|veintiun|veintiuna " +
    "veintidos veintitres veinticuatro veinticinco veintiseis veintisiete veintiocho veintinueve",
);
const ES_TENS = table("treinta cuarenta cincuenta sesenta setenta ochenta noventa");
const ES_HUNDREDS = table(
  "doscient trescient cuatrocient quinient seiscient setecient ochocient novecient",
);
const esSmall = (n: number): string[] => {
  if (n < 30) return ES_SMALL[n]!;
  const tens = ES_TENS[Math.floor(n / 10) - 3]!;
  return n % 10 ? join(tens, ES_SMALL[n % 10]!) : tens;
};

// English
const EN_SMALL = table(
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen " +
    "fifteen sixteen seventeen eighteen nineteen",
);
const EN_TENS = table("twenty thirty forty fifty sixty seventy eighty ninety");
const enSmall = (n: number): string[] => {
  if (n < 20) return EN_SMALL[n]!;
  const tens = EN_TENS[Math.floor(n / 10) - 2]!;
  return n % 10 ? join(tens, EN_SMALL[n % 10]!) : tens;
};

// German writes a number below a hundred as one word.
const DE_SMALL = table(
  "null eins|ein|eine|einen|einem|einer zwei|zwo drei vier fünf sechs sieben acht neun zehn elf " +
    "zwölf dreizehn vierzehn fünfzehn sechzehn siebzehn achtzehn neunzehn",
);
const DE_TENS = table("zwanzig dreißig vierzig fünfzig sechzig siebzig achtzig neunzig");
const DE_UNITS = table("ein zwei|zwo drei vier fünf sechs sieben acht neun");
const deSmall = (n: number): string[] => {
  if (n < 20) return DE_SMALL[n]!;
  const tens = DE_TENS[Math.floor(n / 10) - 2]!;
  if (n % 10 === 0) return tens;
  return DE_UNITS[(n % 10) - 1]!.flatMap((unit) => tens.map((t) => `${unit}und${t}`));
};

// French
const FR_SMALL = table(
  "zéro un|une deux trois quatre cinq six sept huit neuf dix onze douze treize quatorze quinze " +
    "seize",
);
const FR_TENS = table("vingt trente quarante cinquante soixante");
const frSmall = (n: number): string[] => {
  if (n <= 16) return FR_SMALL[n]!;
  if (n < 20) return join(["dix"], FR_SMALL[n - 10]!);
  const unit = n % 10 ? FR_SMALL[n % 10]! : [""];
  if (n < 70) return join(FR_TENS[Math.floor(n / 10) - 2]!, unit);
  if (n < 80) return [...join(["soixante"], frSmall(n - 60)), ...join(["septante"], unit)];
  const eighty = ["quatre vingt", "huitante", "octante"];
  if (n === 80) return [...eighty, "quatre vingts"];
  if (n < 90) return join(eighty, unit);
  return [...join(["quatre vingt"], frSmall(n - 80)), ...join(["nonante"], unit)];
};

// Italian writes a number below a hundred as one word.
const IT_SMALL = table(
  "zero uno|un|una due tre quattro cinque sei sette otto nove dieci undici dodici tredici " +
    "quattordici quindici sedici diciassette diciotto diciannove",
);
const IT_TENS = table("venti trenta quaranta cinquanta sessanta settanta ottanta novanta");
const itSmall = (n: number): string[] => {
  if (n < 20) return IT_SMALL[n]!;
  const tens = IT_TENS[Math.floor(n / 10) - 2]![0]!;
  const unit = n % 10;
  if (unit === 0) return [tens];
  // «venti» and «uno» make «ventuno».
  if (unit === 1 || unit === 8)
    return IT_SMALL[unit]!.filter((u) => u !== "una").map((u) => `${tens.slice(0, -1)}${u}`);
  return [`${tens}${IT_SMALL[unit]![0]}`];
};

// Serbian, in Latin script, with the Croatian and ijekavian forms that a model can write.
const SR_SMALL = table(
  "nula jedan|jedna|jedno|jednu dva|dve|dvije tri četiri pet šest sedam osam devet deset " +
    "jedanaest dvanaest trinaest četrnaest petnaest šesnaest sedamnaest osamnaest devetnaest",
);
const SR_TENS = table(
  "dvadeset trideset četrdeset pedeset šezdeset sedamdeset osamdeset devedeset",
);
const SR_HUNDREDS = [
  ["sto", "stotinu", "stotina", "jedna stotina", "jednu stotinu"],
  ["dvesta", "dvesto", "dvjesto", "dvjesta", "dve stotine", "dvije stotine"],
  ["trista", "tristo", "tri stotine"],
  ["četiristo", "četiristotine", "četiri stotine"],
  ["petsto", "petstotina", "pet stotina"],
  ["šeststo", "šesto", "šeststotina", "šest stotina"],
  ["sedamsto", "sedamstotina", "sedam stotina"],
  ["osamsto", "osamstotina", "osam stotina"],
  ["devetsto", "devetstotina", "devet stotina"],
];
const srSmall = (n: number): string[] => {
  if (n < 20) return SR_SMALL[n]!;
  const tens = SR_TENS[Math.floor(n / 10) - 2]!;
  return n % 10 ? join(tens, SR_SMALL[n % 10]!) : tens;
};
const srThousands = (t: number): string[] => {
  if (t === 1) return join(["", "jedna", "jednu"], ["hiljada", "hiljadu", "tisuća", "tisuću"]);
  return join(SR_SMALL[t]!, t < 5 ? ["hiljade", "tisuće"] : ["hiljada", "tisuća"]);
};

const GRAMMARS: Readonly<Record<string, Grammar>> = {
  es: {
    filler: "y",
    small: esSmall,
    hundreds: (h, more) => {
      if (h === 1) return [more ? "ciento" : "cien"];
      const stem = ES_HUNDREDS[h - 2]![0]!;
      return [`${stem}os`, `${stem}as`];
    },
    thousands: (t) => (t === 1 ? ["mil"] : join(ES_SMALL[t]!, ["mil"])),
  },
  en: {
    filler: "and",
    small: enSmall,
    hundreds: (h) =>
      h === 1 ? ["one hundred", "a hundred", "hundred"] : join(EN_SMALL[h]!, ["hundred"]),
    thousands: (t) =>
      t === 1 ? ["one thousand", "a thousand", "thousand"] : join(EN_SMALL[t]!, ["thousand"]),
    other: (n) => {
      const high = Math.floor(n / 100);
      const low = n % 100;
      const year =
        n >= 1100 && n < 2100 && low
          ? join(enSmall(high), low < 10 ? join(["oh"], EN_SMALL[low]!) : enSmall(low))
          : [];
      return [...byHundreds(n, enSmall, "hundred"), ...year];
    },
  },
  de: {
    filler: "und",
    small: deSmall,
    hundreds: (h) =>
      h === 1
        ? ["hundert", "einhundert", "einhundertund", "hundertund"]
        : join(DE_UNITS[h - 1]!, ["hundert"]),
    thousands: (t) => (t === 1 ? ["tausend", "eintausend"] : join(DE_UNITS[t - 1]!, ["tausend"])),
    other: (n) => byHundreds(n, deSmall, "hundert"),
  },
  fr: {
    filler: "et",
    small: frSmall,
    hundreds: (h) => (h === 1 ? ["cent"] : join(FR_SMALL[h]!, ["cent", "cents"])),
    thousands: (t) => (t === 1 ? ["mille"] : join(FR_SMALL[t]!, ["mille"])),
    other: (n) => byHundreds(n, frSmall, "cent"),
  },
  it: {
    filler: "e",
    small: itSmall,
    // «cento» and «otto» can make «centotto».
    hundreds: (h) => {
      if (h === 1) return ["cento", "cent"];
      const unit = IT_SMALL[h]![0]!;
      return [`${unit}cento`, `${unit}cent`];
    },
    thousands: (t) => (t === 1 ? ["mille"] : [`${IT_SMALL[t]![0]}mila`]),
  },
  sr: {
    filler: "i",
    small: srSmall,
    hundreds: (h) => SR_HUNDREDS[h - 1]!,
    thousands: srThousands,
  },
};

function said(n: number, grammar: Grammar): string[] {
  if (n < 100) return grammar.small(n);
  if (n < 1000) {
    const rest = n % 100;
    const hundreds = grammar.hundreds(Math.floor(n / 100), rest > 0);
    return rest ? join(hundreds, grammar.small(rest)) : hundreds;
  }
  const rest = n % 1000;
  const thousands = grammar.thousands(Math.floor(n / 1000));
  return [
    ...(rest ? join(thousands, said(rest, grammar)) : thousands),
    ...(grammar.other?.(n) ?? []),
  ];
}

/** One text to compare: no spaces, no hyphens, no accents and no filler word. */
const squeezed = (words: readonly string[], filler: string) =>
  words
    .flatMap((w) => w.split(/[\s-]+/))
    .filter((w) => w !== filler)
    .join("")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replaceAll("ß", "ss");

/**
 * Tells whether words say a number, for a language. The words are in lower case, and Serbian ones in
 * Latin script. It keeps what it wrote out, so make one for each check.
 */
export function numberWords(language: string) {
  const grammar = GRAMMARS[language];
  const ways = new Map<number, Set<string>>();
  return (words: readonly string[], value: number): boolean => {
    if (!grammar || value > 9999) return false;
    // A number does not start or end with its filler: «y tres» is not «3».
    if (words[0] === grammar.filler || words.at(-1) === grammar.filler) return false;
    let set = ways.get(value);
    if (!set) {
      set = new Set(said(value, grammar).map((way) => squeezed([way], grammar.filler)));
      ways.set(value, set);
    }
    return set.has(squeezed(words, grammar.filler));
  };
}
