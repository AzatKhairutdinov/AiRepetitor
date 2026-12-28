// Which layout «Словарь» has. The details of a word are drawn in one place only, in the card or under
// the row, so classes alone cannot place them.
import { useSyncExternalStore } from "react";

/** The breakpoint `spread`, 900 px: from it the notebook has two sheets and the card its own. */
const WIDE = "(min-width: 56.25rem)";

const subscribe = (change: () => void) => {
  const media = matchMedia(WIDE);
  media.addEventListener("change", change);
  return () => media.removeEventListener("change", change);
};

/** A page drawn with no window has no width to read: it gets the narrow layout. */
export function useWideScreen(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => matchMedia(WIDE).matches,
    () => false,
  );
}
