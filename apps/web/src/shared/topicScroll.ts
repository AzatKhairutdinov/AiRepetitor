/** Which topic of a long page is on screen, and a scroll to a chosen one. «Конспект» and «Учебник» use it. */
import { useCallback, useEffect, useRef, useState } from "react";

/** A topic is on screen from the moment its top is this far down the window, in px. */
const LINE = 200;

/**
 * The last topic whose top has passed the line; before the first one, the first. At the end of the
 * page the last topic in the window counts, for a short one never reaches the line.
 */
export function topicOnScreen(
  tops: readonly number[],
  windowHeight: number,
  atEnd: boolean,
): number {
  const line = atEnd ? windowHeight : LINE;
  return Math.max(
    0,
    tops.findLastIndex((top) => top <= line),
  );
}

export function useTopicScroll(ids: readonly string[]) {
  const [onScreen, setOnScreen] = useState<string>();
  // A chosen topic stays named until the person moves the page: the scroll to it passes others,
  // and a topic near the end cannot reach the line.
  const chosen = useRef(false);
  const list = ids.join(" ");

  useEffect(() => {
    const known = list ? list.split(" ") : [];
    const find = () => {
      if (chosen.current) return;
      const tops = known.map(
        (id) => document.getElementById(id)?.getBoundingClientRect().top ?? Infinity,
      );
      const atEnd =
        window.scrollY > 0 &&
        window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
      setOnScreen(known[topicOnScreen(tops, window.innerHeight, atEnd)]);
    };
    const release = () => {
      chosen.current = false;
    };
    const moves = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    const frame = requestAnimationFrame(find);
    window.addEventListener("scroll", find, { passive: true });
    for (const move of moves) window.addEventListener(move, release, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", find);
      for (const move of moves) window.removeEventListener(move, release);
    };
  }, [list]);

  const scrollTo = useCallback((id: string) => {
    chosen.current = true;
    setOnScreen(id);
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById(id)?.scrollIntoView({ behavior: still ? "auto" : "smooth" });
  }, []);

  // Until the first look at the page, and after a topic went away, the first one.
  return { onScreen: onScreen && ids.includes(onScreen) ? onScreen : ids[0], scrollTo };
}
