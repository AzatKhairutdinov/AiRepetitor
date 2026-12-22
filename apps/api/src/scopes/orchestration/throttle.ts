// Workers have no timer or start hook: the app's requests start the background looks.
import type { Env } from "../../shared/env.ts";

/** A request starts a new look at most this often. */
const LOOK_EVERY_MS = 5 * 60 * 1000;

/**
 * A look that the first request after a start begins, and later a request every 5 minutes at most.
 * Returns the look that began, or null when none did. A look that failed is made again by the next
 * request.
 */
export function throttledLook(look: (env: Env) => Promise<void>, failure: string) {
  let lastLook: number | null = null;
  let looking: Promise<void> | null = null;
  return (env: Env, now = Date.now()): Promise<void> | null => {
    if (looking) return null;
    // A clock that went back counts as a new time.
    if (lastLook !== null && now >= lastLook && now - lastLook < LOOK_EVERY_MS) return null;
    lastLook = now;
    const started: Promise<void> = look(env)
      .catch((error) => {
        console.error(failure, error);
        lastLook = null;
      })
      .finally(() => {
        looking = null;
      });
    looking = started;
    return started;
  };
}
