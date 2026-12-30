/**
 * Calls `then` once, when at least half of `element` is on the screen. Returns what stops the wait.
 */
export function whenHalfSeen(element: Element, then: () => void): () => void {
  const watch = new IntersectionObserver(
    (entries) => {
      // The first call says where the element stands now, also when only a strip of it shows. A
      // browser may round half down a little.
      if (!entries.some((entry) => entry.isIntersecting && entry.intersectionRatio >= 0.49)) return;
      watch.disconnect();
      then();
    },
    { threshold: 0.5 },
  );
  watch.observe(element);
  return () => watch.disconnect();
}
