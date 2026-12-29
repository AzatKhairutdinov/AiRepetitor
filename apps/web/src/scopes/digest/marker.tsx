import { type Piece, cutAt, phraseStarts } from "@airepetitor/formats/phrases";
import type { Digest } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { Mark } from "@/shared/study/parts.tsx";
import { Target } from "@/shared/study/target.tsx";

export type { Piece };

/** The text cut at its main phrases. A phrase counts word for word, never as a part of a word. */
export function markPieces(text: string, phrases: readonly string[]): Piece[] {
  return cutAt(
    text,
    phrases.map((p) => p.trim()),
    phraseStarts,
  );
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

const marker = (children: React.ReactNode) => <Mark className="px-1 print:px-0.5">{children}</Mark>;

/** A text of the lesson with the yellow marker behind its main phrases. */
export function Marked({ pieces }: { pieces: readonly Piece[] }) {
  const runs = pieces.map((piece) => ({
    text: piece.text,
    mark: piece.marked ? marker : undefined,
  }));
  return <Target text={runs} asWritten />;
}
