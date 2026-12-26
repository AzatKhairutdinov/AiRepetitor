// Serbian Latin → Cyrillic, letter for letter by the standard table. Only Latin letters change:
// Russian Cyrillic text passes through as it is.

const DIGRAPHS: Readonly<Record<string, string>> = {
  lj: "љ",
  nj: "њ",
  dž: "џ",
};

const LETTERS: Readonly<Record<string, string>> = {
  a: "а",
  b: "б",
  c: "ц",
  č: "ч",
  ć: "ћ",
  d: "д",
  đ: "ђ",
  e: "е",
  f: "ф",
  g: "г",
  h: "х",
  i: "и",
  j: "ј",
  k: "к",
  l: "л",
  m: "м",
  n: "н",
  o: "о",
  p: "п",
  r: "р",
  s: "с",
  š: "ш",
  t: "т",
  u: "у",
  v: "в",
  z: "з",
  ž: "ж",
};

// Words where the two letters of a digraph are on the two sides of a prefix and stay two letters:
// «nad-živeti» is «надживети». The match is the prefix.
const SPLIT =
  /(?<!\p{L})(?:nad(?=živ)|od(?=živ|žal|žvak)|pod(?=žeg|žet|žig|žiz)|in(?=jek)|kon(?=jug|junk))/giu;

const isUpper = (ch: string) => ch !== ch.toLowerCase();

export function latinToCyrillic(text: string): string {
  const s = text.normalize("NFC");
  // Where the last letter of such a prefix stands: no digraph starts there.
  const split = new Set([...s.matchAll(SPLIT)].map((m) => m.index + m[0].length - 1));
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const pair = s.slice(i, i + 2);
    const digraph = split.has(i) ? undefined : DIGRAPHS[pair.toLowerCase()];
    if (digraph) {
      // Lj, LJ → Љ; lj → љ.
      out += isUpper(pair[0]!) ? digraph.toUpperCase() : digraph;
      i++;
      continue;
    }
    const ch = s[i]!;
    const letter = LETTERS[ch.toLowerCase()];
    out += letter ? (isUpper(ch) ? letter.toUpperCase() : letter) : ch;
  }
  return out;
}

const BACK = new Map(
  Object.entries({ ...DIGRAPHS, ...LETTERS }).map(([latin, cyrillic]) => [cyrillic, latin]),
);

/** Serbian Cyrillic → Latin. Latin letters and Cyrillic letters Serbian has not stay as they are. */
export const cyrillicToLatin = (text: string): string =>
  text.normalize("NFC").replace(/\p{Script=Cyrillic}/gu, (ch) => {
    const latin = BACK.get(ch.toLowerCase());
    if (latin === undefined) return ch;
    return isUpper(ch) ? latin[0]!.toUpperCase() + latin.slice(1) : latin;
  });
