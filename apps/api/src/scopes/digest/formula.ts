// Whether the result of a formula comes from its parts: «a + el → al» does, «yo + paso → paso»
// does not (ADR 0041). Code knows no irregular forms, so it judges only how the words look.
import type { RuleFormula } from "../../../../../libs/contract/src/server/api.schemas.ts";

/** Two words that a language writes as one: Spanish, French, German, Portuguese and Italian. */
const CONTRACTIONS = new Map(
  [
    "a+el=al de+el=del con+mí=conmigo con+ti=contigo con+sí=consigo",
    "à+le=au à+les=aux de+le=du de+les=des",
    "in+dem=im in+das=ins an+dem=am an+das=ans zu+dem=zum zu+der=zur von+dem=vom bei+dem=beim",
    "auf+das=aufs",
    "de+o=do de+a=da de+os=dos de+as=das em+o=no em+a=na em+os=nos em+as=nas a+o=ao a+a=à",
    "a+os=aos a+as=às por+o=pelo por+a=pela por+os=pelos por+as=pelas em+um=num em+uma=numa",
    "de+um=dum de+uma=duma",
    "a+il=al a+lo=allo a+la=alla a+i=ai a+gli=agli a+le=alle",
    "di+il=del di+lo=dello di+la=della di+i=dei di+gli=degli di+le=delle",
    "da+il=dal da+lo=dallo da+la=dalla da+i=dai da+gli=dagli da+le=dalle",
    "in+il=nel in+lo=nello in+la=nella in+i=nei in+gli=negli in+le=nelle",
    "su+il=sul su+lo=sullo su+la=sulla su+i=sui su+gli=sugli su+le=sulle con+il=col",
  ]
    .join(" ")
    .split(" ")
    .map((entry) => entry.split("=") as [string, string]),
);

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
 * another word, so «ir + a + инфинитив → voy a comer» passes when the result has as many other
 * words as there are parts it does not show.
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
  const used = new Set<string>();
  const hold = (word: string, ...at: number[]) => {
    used.add(word);
    for (const i of at) held.add(i);
  };

  for (const i of studied) {
    for (const reading of read[i]!) {
      const found = reading.map((token) => words.find((word) => shows(word, token)));
      if (found.every((word) => word !== undefined)) for (const word of found) hold(word, i);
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
  // The other words of the result stand for the parts in Russian and for the irregular forms.
  const others = words.filter((word) => !used.has(word)).length;
  return others >= unshown + (parts.length - studied.length);
}
