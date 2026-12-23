// The time of a session. It runs only while the session screen is visible and no break is open.
import { useEffect, useState } from "react";
import type { WorkoutMinutes } from "../../../../../libs/contract/src/client/api.schemas.ts";

/** A session of 60 minutes has one break, at its middle. */
export const breakDue = (minutes: WorkoutMinutes, seconds: number) =>
  minutes === 60 && seconds >= 30 * 60;

/**
 * Counts the seconds the screen was visible, without the time of a break. `now` gives milliseconds;
 * the clock starts hidden.
 */
export function createClock(now: () => number) {
  let total = 0;
  let since: number | null = null;
  let visible = false;
  let paused = false;
  const follow = () => {
    if (visible && !paused) since ??= now();
    else {
      if (since !== null) total += now() - since;
      since = null;
    }
  };
  return {
    show: () => {
      visible = true;
      follow();
    },
    hide: () => {
      visible = false;
      follow();
    },
    /** A break starts. */
    pause: () => {
      paused = true;
      follow();
    },
    /** The break ends. */
    resume: () => {
      paused = false;
      follow();
    },
    seconds: () => Math.floor((total + (since === null ? 0 : now() - since)) / 1000),
  };
}

/** The clock of the session on the screen: `seconds` follows it, `read` gives it now. */
export function useSessionClock() {
  const [clock] = useState(() => createClock(() => performance.now()));
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const follow = () => (document.visibilityState === "visible" ? clock.show() : clock.hide());
    follow();
    document.addEventListener("visibilitychange", follow);
    const tick = setInterval(() => setSeconds(clock.seconds()), 1000);
    return () => {
      clearInterval(tick);
      document.removeEventListener("visibilitychange", follow);
      clock.hide();
    };
  }, [clock]);
  return { seconds, read: clock.seconds, pause: clock.pause, resume: clock.resume };
}
