// What «a text quotes a wrong phrase» means, for the saved lessons that hold pairs of a wrong phrase
// and a right one (stored.ts): the whole phrase, capitals and accents count, outside the right side.
import { phraseStarts } from "@airepetitor/formats/phrases";

/** A side of a pair or a text, without what makes no difference: stars and extra spaces. */
export const plain = (text: string) =>
  text.normalize("NFC").replace(/\*/g, "").replace(/\s+/g, " ").trim();

export const side = (text: string) => plain(text).replace(/(?<!\.)\.$/, "");

/** The two sides differ at most in spaces, stars or a final period. Capitals and accents count. */
export const sameSides = (wrong: string, right: string) => side(wrong) === side(right);

/** Where the phrase stands as a whole, also with the capital that starts a sentence. */
const standsAt = (text: string, phrase: string) =>
  [...new Set([phrase, phrase.charAt(0).toUpperCase() + phrase.slice(1)])].flatMap((written) =>
    phraseStarts(text, written).map((at) => ({ from: at, to: at + written.length })),
  );

/**
 * True when one of the `texts` uses the wrong side as correct: the phrase stands there whole and
 * not inside the right side.
 */
export function usedAsCorrect(wrong: string, right: string, texts: readonly string[]): boolean {
  const [phrase, correct] = [side(wrong), side(right)];
  if (!phrase) return false;
  return texts.map(plain).some((text) => {
    const rights = correct ? standsAt(text, correct) : [];
    return standsAt(text, phrase).some(
      (found) => !rights.some((r) => r.from <= found.from && found.to <= r.to),
    );
  });
}
