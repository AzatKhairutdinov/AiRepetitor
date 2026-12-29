/** What this browser remembers for the entry: that somebody signed in here, and that this tab saw the cover. */
import { openedBefore } from "../../shared/lastOpened.ts";

const SIGNED_IN_KEY = "airepetitor.signedIn";
const COVER_KEY = "airepetitor.coverSeen";

/** Runs a storage call; a blocked or full store only means nothing is remembered. */
function attempt<T>(call: () => T): T | undefined {
  try {
    return call();
  } catch {
    return undefined;
  }
}

/** Whether somebody signed in on this browser before. A browser that opened a language counts too: that was before the mark. */
export const signedInBefore = () =>
  openedBefore() || Boolean(attempt(() => localStorage.getItem(SIGNED_IN_KEY)));

export const markSignedIn = () => attempt(() => localStorage.setItem(SIGNED_IN_KEY, "1"));

/** Whether this tab already saw the notebook cover. */
export const coverSeen = () => Boolean(attempt(() => sessionStorage.getItem(COVER_KEY)));

export const rememberCover = () => attempt(() => sessionStorage.setItem(COVER_KEY, "1"));
