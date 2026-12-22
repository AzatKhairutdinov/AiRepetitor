import type { Digest } from "../../../../../libs/contract/src/client/api.schemas.ts";

/** A part of a text: inside a main phrase of the lesson or outside. */
export interface Piece {
  text: string;
  marked: boolean;
}

const LETTER = /[\p{L}\p{N}]/u;

/** True when one word runs across the position `at`. */
const cutsWord = (text: string, at: number) =>
  LETTER.test(text[at - 1] ?? "") && LETTER.test(text[at] ?? "");

/** The text cut at its main phrases. A phrase counts word for word, never as a part of a word. */
export function markPieces(text: string, phrases: readonly string[]): Piece[] {
  const marked = Array.from({ length: text.length }, () => false);
  for (const phrase of phrases.map((p) => p.trim()).filter(Boolean))
    for (let at = text.indexOf(phrase); at >= 0; at = text.indexOf(phrase, at + 1)) {
      const end = at + phrase.length;
      if (!cutsWord(text, at) && !cutsWord(text, end)) marked.fill(true, at, end);
    }

  const pieces: Piece[] = [];
  for (let from = 0, to = 1; to <= text.length; to++)
    if (to === text.length || marked[to] !== marked[from]) {
      pieces.push({ text: text.slice(from, to), marked: marked[from]! });
      from = to;
    }
  return pieces;
}

/**
 * «О чём материал» and the block rules, cut at the main phrases. A lesson that shows none of them,
 * such as one written before the marker, has the whole «О чём материал» marked.
 */
export function markLesson(digest: Digest): { about: Piece[]; rules: Piece[][][] } {
  const phrases = digest.keyPhrases ?? [];
  const about = markPieces(digest.about, phrases);
  const rules = digest.blocks.map((block) => block.rules.map((rule) => markPieces(rule, phrases)));
  const found = [...about, ...rules.flat(2)].some((piece) => piece.marked);
  return { about: found ? about : [{ text: digest.about, marked: true }], rules };
}

/** A text of the lesson with the yellow marker behind its main phrases. */
export function Marked({ pieces }: { pieces: readonly Piece[] }) {
  return pieces.map((piece, i) =>
    piece.marked ? (
      <mark key={i} className="box-decoration-clone rounded-sm bg-marker px-0.5 text-foreground">
        {piece.text}
      </mark>
    ) : (
      piece.text
    ),
  );
}
