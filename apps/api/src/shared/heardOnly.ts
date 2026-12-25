// Whether a phrase of a lesson stands in a recording only (ADR 0041). The Code Checks of the writer
// of «Конспект» and the rules of a lesson word both ask it.
import { cyrillicToLatin } from "@airepetitor/formats/serbian";
import type { LanguageCode } from "../../../../libs/contract/src/server/api.schemas.ts";

/** Languages that write no spaces between words. */
const UNSPACED: ReadonlySet<LanguageCode> = new Set(["zh", "ja"]);

const APOSTROPHES = /[’‘ʼ´`]/g;
/** Lower case with one kind of apostrophe. */
export const lower = (s: string) => s.toLowerCase().replace(APOSTROPHES, "'");

/** The letters and digits of a text in lower case, its accents kept. */
const exact = (s: string) =>
  lower(s.normalize("NFC").replace(/[*_]/g, "")).match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];

/** The stamp of the time that starts each line of the text of a recording. */
const TIMESTAMP = /^\[[\d:]+\]/gm;

/**
 * Finds whether a phrase is heard only: it stands word for word in the text of a recording and in no
 * written file. Speech recognition may have garbled it. A line of a recording may cut a sentence, so
 * its whole text is one line. A paragraph of a written file is one line.
 */
export function heardOnly(
  language: LanguageCode,
  sources: readonly { text: string; recording?: boolean }[],
) {
  const gap = UNSPACED.has(language) ? "" : " ";
  // Serbian words are stored in Latin letters; a file may hold them in Cyrillic.
  const inLatin = (s: string) => (language === "sr" ? cyrillicToLatin(s) : s);
  const squeeze = (s: string) => `${gap}${exact(inLatin(s)).join(gap)}${gap}`;
  const recorded = sources
    .filter((s) => s.recording)
    .map((s) => squeeze(s.text.replace(TIMESTAMP, "")));
  const written = sources
    .filter((s) => !s.recording)
    .flatMap((s) => s.text.split(/\n\s*\n/))
    .map(squeeze);
  return (phrase: string) => {
    if (!exact(phrase).length) return false;
    const wanted = squeeze(phrase);
    const stands = (line: string) => line.includes(wanted);
    return recorded.some(stands) && !written.some(stands);
  };
}
