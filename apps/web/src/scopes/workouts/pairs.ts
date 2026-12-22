// The taps of «Найди пары»: a word and a translation, tapped in either order, make a pair.

export type Side = "word" | "translation";

export interface Pairing {
  /** For a word by its place, the place of its translation. */
  pairs: Readonly<Record<number, number>>;
  /** The one tapped and not yet paired. */
  picked?: { side: Side; index: number };
}

export function tapPair({ pairs, picked }: Pairing, side: Side, index: number): Pairing {
  // A tap on a paired one takes its pair apart.
  const rest = Object.fromEntries(
    Object.entries(pairs).filter(([word, translation]) =>
      side === "word" ? Number(word) !== index : translation !== index,
    ),
  );
  if (!picked || picked.side === side) {
    const again = picked?.side === side && picked.index === index;
    return { pairs: rest, picked: again ? undefined : { side, index } };
  }
  const word = side === "word" ? index : picked.index;
  const translation = side === "word" ? picked.index : index;
  return { pairs: { ...rest, [word]: translation } };
}
