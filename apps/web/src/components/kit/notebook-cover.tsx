/** The blue cover of the school notebook over a sheet: it opens after a moment, on a click or on a key. */
import { useCallback, useEffect, useState } from "react";
import { PRODUCT_NAME } from "@/lib/product.ts";
import { cn } from "@/lib/utils.ts";
import { Wave } from "./drawn.tsx";

/** How long the cover stays before it opens by itself. */
const WAIT_MS = 3000;
/** How long the cover turns: the time of `animate-turn-cover` in tokens.css. */
const TURN_MS = 1000;

function NotebookCover({
  onOpen,
}: {
  /** Called when the cover is open: the screen takes it away. Give the same function each time. */
  onOpen: () => void;
}) {
  const [turning, setTurning] = useState(false);
  const open = useCallback(() => {
    // With less motion the page does not turn.
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) onOpen();
    else setTurning(true);
  }, [onOpen]);

  useEffect(() => {
    if (turning) {
      const turned = setTimeout(onOpen, TURN_MS);
      return () => clearTimeout(turned);
    }
    const waited = setTimeout(open, WAIT_MS);
    // A key opens the cover wherever the focus is; a shortcut of the browser does not.
    const press = (event: KeyboardEvent) => {
      if (!event.ctrlKey && !event.metaKey && !event.altKey) open();
    };
    addEventListener("keydown", press);
    return () => {
      clearTimeout(waited);
      removeEventListener("keydown", press);
    };
  }, [turning, open, onOpen]);

  return (
    <button
      type="button"
      data-slot="notebook-cover"
      aria-label="Открыть тетрадь"
      onClick={open}
      className={cn(
        "notebook-cover absolute inset-x-4 top-0 bottom-6 z-10 box-border flex origin-left cursor-pointer flex-col items-center rounded-l-sm rounded-r-md border-4 border-notebook-spine bg-notebook p-0 pt-26 pl-8 font-sans focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action sm:inset-0 sm:pt-38 sm:pl-12",
        turning && "animate-turn-cover",
      )}
    >
      <span className="box-border flex w-86 max-w-3/4 flex-col rounded-md bg-card px-6 pt-6 pb-8 outline-2 -outline-offset-10 outline-primary">
        <span className="flex flex-col text-4xl leading-16 font-extrabold text-primary sm:text-5xl">
          {PRODUCT_NAME}
          <Wave className="w-full" />
        </span>
        {["Конспекты", "Уроки", "Тренажёр"].map((line) => (
          <span
            key={line}
            className="border-b-2 border-border text-left text-xl leading-10 font-semibold text-card-foreground"
          >
            {line}
          </span>
        ))}
      </span>
    </button>
  );
}

export { NotebookCover };
