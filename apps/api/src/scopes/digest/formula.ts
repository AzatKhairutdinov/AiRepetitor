// Whether the result of a formula comes from its parts: «a + el → al» does, «yo + paso → paso»
// does not (ADR 0041). Code knows no irregular forms, so it judges only how the words look.
import type { RuleFormula } from "../../../../../libs/contract/src/server/api.schemas.ts";

/**
 * Italian and Portuguese join a preposition to each article: the start of the one word by its
 * preposition and its end by the article.
 */
const JOINED: [starts: Record<string, string>, ends: Record<string, string>][] = [
  [
    { a: "a", di: "de", da: "da", in: "ne", su: "su" },
    { il: "l", lo: "llo", la: "lla", i: "i", gli: "gli", le: "lle" },
  ],
  [
    { de: "d", em: "n" },
    { o: "o", a: "a", os: "os", as: "as", um: "um", uma: "uma" },
  ],
  [{ por: "pel" }, { o: "o", a: "a", os: "os", as: "as" }],
];

/** Two words that a language writes as one: Spanish, French, German, Portuguese and Italian. */
const CONTRACTIONS = new Map([
  ...[
    "a+el=al de+el=del con+mí=conmigo con+ti=contigo con+sí=consigo",
    "à+le=au à+les=aux de+le=du de+les=des",
    "in+dem=im in+das=ins an+dem=am an+das=ans zu+dem=zum zu+der=zur von+dem=vom bei+dem=beim",
    "auf+das=aufs a+o=ao a+a=à a+os=aos a+as=às con+il=col",
  ]
    .join(" ")
    .split(" ")
    .map((entry) => entry.split("=") as [string, string]),
  ...JOINED.flatMap(([starts, ends]) =>
    Object.entries(starts).flatMap(([preposition, start]) =>
      Object.entries(ends).map(([article, end]): [string, string] => [
        `${preposition}+${article}`,
        start + end,
      ]),
    ),
  ),
]);

/** Scripts with no spaces between words or with endings glued to a word: a part is a piece. */
const GLUED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

/** A word of a part; a hyphen at its side tells that it is an ending or a beginning. */
interface Token {
  word: string;
  ending: boolean;
  beginning: boolean;
}

const lower = (text: string) => text.normalize("NFC").replace(/[*_]/g, "").toLowerCase();

/** The words of a text in the studied language: the interface is Russian, so no Cyrillic ones. */
const tokens = (text: string): Token[] =>
  [...lower(text).matchAll(/([-‐–]?)([\p{L}\p{M}]+)([-‐]?)/gu)]
    .filter(([, , word]) => !/\p{Script=Cyrillic}/u.test(word!))
    .map(([, before, word, after]) => ({ word: word!, ending: !!before, beginning: !!after }));

/**
 * The ways to read a part: «el / la» is either word. A part that is whole in brackets may be left
 * out, so it has none.
 */
const readings = (text: string) =>
  /^\s*\([^()]*\)\s*$/.test(text)
    ? []
    : text
        .split(/[/|,()]|\s+или\s+/)
        .map(tokens)
        .filter((reading) => reading.length);

/** The part is only a piece of the word: «-o» of «uso», «ます» of «行きます». */
const isPiece = (word: string, { word: token, ending, beginning }: Token) =>
  word !== token && (ending || beginning || GLUED.test(token));

const commonStart = (a: string, b: string) => {
  let at = 0;
  while (at < a.length && a[at] === b[at]) at++;
  return at;
};

/** The word of the result is the token or a form of it. */
function shows(word: string, { word: token, ending, beginning }: Token): boolean {
  if (word === token) return true;
  if (ending || beginning)
    return (ending && word.endsWith(token)) || (beginning && word.startsWith(token));
  if (GLUED.test(token)) return word.includes(token);
  const same = commonStart(word, token);
  if (same >= 3) return true;
  // A short word and its form: «un» → «una».
  const [short, long] = [Math.min(word.length, token.length), Math.max(word.length, token.length)];
  return short > 1 && same === short && long - short <= 2;
}

/**
 * True when the result of a formula comes from its parts, and when there is no result. At least one
 * part is in the studied language, and the result holds each such part, a form of it or a
 * contraction. A change of ending («-ar» → «-ado») passes. An irregular form cannot be told from
 * another word, so «ser + форма „я“ → soy» passes when the result has as many other words as
 * there are parts it does not show.
 */
export function builtFromParts({ parts, result }: RuleFormula): boolean {
  if (!result?.trim()) return true;
  const read = parts.map((part) => readings(part.text));
  const studied = read.flatMap((ways, i) => (ways.length ? [i] : []));
  if (!studied.length) return false;
  if (result.trim().startsWith("-")) return true;

  // A word with an apostrophe counts as a whole and by its pieces: «l’homme», «l», «homme».
  const whole = lower(result).match(/[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*/gu) ?? [];
  const words = whole.flatMap((word) => word.split(/['’]/));
  const held = new Set<number>();
  // The words that a part shows, and of them the words that leave no room for another part.
  const used = new Set<string>();
  const filled = new Set<string>();
  const hold = (word: string, ...at: number[]) => {
    used.add(word);
    filled.add(word);
    for (const i of at) held.add(i);
  };

  for (const i of studied) {
    for (const reading of read[i]!) {
      const found = reading.map((token) => words.find((word) => shows(word, token)));
      if (found.every((word) => word !== undefined))
        for (const [at, word] of found.entries())
          if (isPiece(word, reading[at]!)) {
            // «amar + -o» → «amo»: the word of an ending still stands for the changed «amar».
            used.add(word);
            held.add(i);
          } else hold(word, i);
    }
    // Parts written together: «habl + é» → «hablé», «por + qué» → «porqué».
    let joined = [""];
    for (let j = i; j < read.length && read[j]!.length; j++) {
      joined = joined.flatMap((start) =>
        read[j]!.map((reading) => start + reading.map((t) => t.word).join("")),
      );
      const word = words.find((w) => joined.includes(w));
      if (word) hold(word, ...Array.from({ length: j - i + 1 }, (_, k) => i + k));
    }
    // A contraction of two parts: «a + el» → «al», «do + not» → «don’t».
    for (const left of read[i]!)
      for (const right of read[i + 1] ?? []) {
        const [a, b] = [left.at(-1)!.word, right[0]!.word];
        const short = CONTRACTIONS.get(`${a}+${b}`);
        if (short && words.includes(short)) hold(short, i, i + 1);
        for (const word of whole)
          if (/['’]/.test(word) && word.startsWith(a[0]!) && word.endsWith(b.at(-1)!)) {
            for (const piece of word.split(/['’]/)) used.add(piece);
            hold(word, i, i + 1);
          }
      }
  }
  // An ending written as its own part: «hablar + é» → «hablé».
  for (const i of studied)
    if (!held.has(i)) {
      const piece = read[i]!.find(([token, more]) => {
        if (more) return false;
        return [...used].some((w) => w.endsWith(token!.word) || w.startsWith(token!.word));
      });
      if (piece) held.add(i);
    }

  const unshown = studied.filter((i) => !held.has(i)).length;
  if (!unshown) return true;
  // Each part that the result does not show needs a word of its own for its irregular form.
  return words.filter((word) => !filled.has(word)).length >= unshown;
}
