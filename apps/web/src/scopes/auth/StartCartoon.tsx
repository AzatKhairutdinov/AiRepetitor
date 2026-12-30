/** The cartoon of the first screen of the start page, with the button that plays it again. */
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { cn } from "@/lib/utils.ts";
import { whenHalfSeen } from "./startSeen.ts";
import { START_TEXTS } from "./startTexts.ts";

/**
 * The cartoon plays once, when half of it first comes on the screen, then its last picture stands
 * and the button plays it again. With less motion the last picture stands from the start, with no
 * button. With a `moment`, in seconds, the picture of that moment stands, for a picture test.
 *
 * The drawing keeps its place before it comes: its code is a part of its own, which loads after the
 * page shows, so the headline and the button do not wait for it. CSS alone moves the drawing with
 * the width of the window, so it goes on from the same moment.
 */
export function StartCartoon({ moment }: { moment?: number }) {
  const { cartoon } = START_TEXTS;
  const picture = useRef<SVGSVGElement>(null);
  const replay = useRef<() => void>(undefined);
  const [art, setArt] = useState("");
  const [ended, setEnded] = useState(false);

  useEffect(() => {
    let left = false;
    let stop = () => {};
    import("./startCartoonArt.ts")
      .then(({ CARTOON_END, cartoonFrame, drawCartoon }) => {
        if (left) return;
        if (moment !== undefined) {
          setArt(drawCartoon(moment));
          return;
        }
        const calm = matchMedia("(prefers-reduced-motion: reduce)");
        let running = 0;
        let unwatch = () => {};
        const play = () => {
          cancelAnimationFrame(running);
          setEnded(false);
          let start: number | undefined;
          let shown: number | undefined;
          const step = (now: number) => {
            start ??= now;
            const t = Math.min((now - start) / 1000, CARTOON_END);
            const next = cartoonFrame(t);
            if (next !== shown) {
              shown = next;
              setArt(drawCartoon(next));
            }
            if (t < CARTOON_END) running = requestAnimationFrame(step);
            else setEnded(true);
          };
          running = requestAnimationFrame(step);
        };
        // At the start, and again when the visitor changes how much motion they ask for.
        const begin = () => {
          cancelAnimationFrame(running);
          unwatch();
          setEnded(false);
          setArt(drawCartoon(calm.matches ? CARTOON_END : 0));
          if (!calm.matches) unwatch = whenHalfSeen(picture.current!, play);
        };
        replay.current = play;
        calm.addEventListener("change", begin);
        begin();
        stop = () => {
          calm.removeEventListener("change", begin);
          cancelAnimationFrame(running);
          unwatch();
        };
      })
      // The page leads to the sign-up with no drawing too, so it stands without one.
      .catch(() => {});
    return () => {
      left = true;
      stop();
    };
  }, [moment]);

  return (
    // On a wide window it stands at the right of the text, below the patch of the day.
    <div
      data-slot="start-cartoon"
      className="mt-8 flex w-full max-w-132 flex-col wide:absolute wide:top-30 wide:right-0 wide:mt-0 wide:w-144 wide:max-w-none"
    >
      <svg
        ref={picture}
        role="img"
        aria-label={cartoon.pictureLabel}
        viewBox="0 100 576 468"
        className="block aspect-16/13 w-full text-primary"
        dangerouslySetInnerHTML={{ __html: art }}
      />
      {/* While it cannot be pressed it keeps its place, so nothing moves when it shows. */}
      <Button
        variant="link"
        size="flush"
        className={cn("self-start wide:-mt-2 wide:mr-6 wide:self-end", !ended && "invisible")}
        onClick={() => replay.current?.()}
      >
        {cartoon.again}
      </Button>
    </div>
  );
}
