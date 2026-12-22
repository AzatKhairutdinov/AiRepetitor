// The time of a session. It runs only while the session screen is visible.
import { useEffect, useState } from "react";

/** Counts the seconds the screen was visible. `now` gives milliseconds; the clock starts hidden. */
export function createClock(now: () => number) {
  let total = 0;
  let since: number | null = null;
  return {
    show: () => {
      since ??= now();
    },
    hide: () => {
      if (since !== null) total += now() - since;
      since = null;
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
  return { seconds, read: clock.seconds };
}
