/** The hand-drawn marks of the notebook: the wave under a word, the tick, the box, the frame of a block and the red corrections. */
import * as React from "react";
import { cn } from "@/lib/utils.ts";
import { cellRowClass } from "./cell-row.tsx";
import { penFrame, penLine } from "./doodle-art.ts";

/** A line drawn by hand under what is chosen or what opens a list. It takes the colour of its text. */
function Wave({ className }: { className?: string }) {
  return (
    <svg
      data-slot="wave"
      aria-hidden="true"
      viewBox="0 0 100 7"
      preserveAspectRatio="none"
      className={cn("pointer-events-none block h-1.75 animate-draw overflow-visible", className)}
    >
      <path
        d="M1 5C30 1 60 6 99 2"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

const MARK_PATHS = {
  tick: "M3 14l6 7L23 3",
  // The empty box, and the tick that runs out of it.
  box: "M2 3c6-1 14-1 20 0 1 6 0 13 0 19-7 1-13 0-20 0-1-6 0-13 0-20",
  boxTick: "M5 12l6 7L25-4",
};

function Mark({
  paths,
  label,
  className,
}: {
  paths: readonly string[];
  /** What the mark says. Without it a screen reader skips the mark. */
  label?: string;
  className?: string;
}) {
  return (
    <svg
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      viewBox="0 0 24 24"
      className={cn("inline-block size-4.5 shrink-0 overflow-visible text-primary", className)}
    >
      {paths.map((d) => (
        <path
          key={d}
          d={d}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </svg>
  );
}

/** The tick of what is known or done. */
function Tick(props: { label?: string; className?: string }) {
  return (
    <span data-slot="tick" className="inline-flex">
      <Mark paths={[MARK_PATHS.tick]} {...props} />
    </span>
  );
}

/** A box, empty or with a tick. */
function TickBox({ checked, ...props }: { checked: boolean; label?: string; className?: string }) {
  return (
    <span data-slot="tick-box" data-checked={checked} className="inline-flex">
      <Mark paths={checked ? [MARK_PATHS.box, MARK_PATHS.boxTick] : [MARK_PATHS.box]} {...props} />
    </span>
  );
}

/** A wrong answer, struck through with a red line. */
function Struck({ className, children, ...props }: React.ComponentProps<"del">) {
  return (
    <del data-slot="struck" className={cn("relative no-underline", className)} {...props}>
      {children}
      <svg
        aria-hidden="true"
        viewBox="0 0 300 60"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 h-full w-full animate-draw text-destructive"
      >
        <path
          d="M8 34C90 25 200 34 292 26"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </del>
  );
}

/** A mistake that the red pen crosses out from the left, with one line on each row of its text. */
function PenStrike({ children }: { children: string }) {
  return (
    <del
      data-slot="pen-strike"
      data-text={children}
      className="pen-strike inline-block max-w-full min-w-0 text-destructive no-underline"
    >
      {children}
    </del>
  );
}

// The line of one tile, which also crosses the space to the tile beside it.
const penTileClass =
  "*:invisible *:relative *:after:visible *:after:absolute *:after:-inset-x-1 *:after:top-1/2 *:after:h-0.5 *:after:bg-destructive";

/**
 * Tiles that the red pen crosses out as one answer: a line on each of their rows. An unseen copy of
 * the tiles holds the line, so `className` gives the layout of both.
 */
function PenRows({
  cells = false,
  className,
  children,
}: {
  /** The tiles are the cells of a `CellRow`: they keep its one row. */
  cells?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const rowsClass = cn(cells ? cellRowClass : "flex flex-wrap", className);
  return (
    <del data-slot="pen-rows" className={cn("relative w-full min-w-0 no-underline", rowsClass)}>
      {children}
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-0 animate-strike",
          penTileClass,
          rowsClass,
        )}
      >
        {children}
      </span>
    </del>
  );
}

/**
 * The right answer that the pen writes in blue after its line. A screen reader skips it, as the
 * verdict says the same answer.
 */
function PenWrite({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="pen-write"
      aria-hidden="true"
      className={cn(
        "inline-block max-w-full min-w-0 animate-rewrite wrap-break-word text-primary",
        className,
      )}
      {...props}
    />
  );
}

/** The small red number of a correction, at the letter it is about. */
function FixNumber({ className, ...props }: React.ComponentProps<"sup">) {
  return (
    <sup
      data-slot="fix-number"
      className={cn("text-xs font-bold text-destructive", className)}
      {...props}
    />
  );
}

/**
 * The frame of a block, drawn by the pen inside the box round it, which is `relative isolate`: four
 * strokes that cross at the corners. In a window narrower than 840 px it is one line at the top of
 * the box. It is drawn in the browser, and again when the box changes its size. `seed` picks how the
 * strokes waver.
 */
function PenFrame({ seed }: { seed: number }) {
  const boxRef = React.useRef<HTMLDivElement>(null);
  const [{ width, height }, setSize] = React.useState({ width: 0, height: 0 });

  React.useEffect(() => {
    const box = boxRef.current!;
    const sizes = new ResizeObserver(() =>
      setSize({ width: box.offsetWidth, height: box.offsetHeight }),
    );
    sizes.observe(box);
    return () => sizes.disconnect();
  }, []);

  return (
    <div
      ref={boxRef}
      data-slot="pen-frame"
      aria-hidden="true"
      className="pointer-events-none absolute top-0 right-5 left-10 -z-10 h-2 text-primary page:top-6 page:right-8 page:bottom-6 page:left-16 page:h-auto wide:right-12 wide:left-18 print:hidden"
    >
      {width > 0 && (
        <svg
          className="block size-full overflow-visible"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        >
          <g data-part="frame" className="hidden page:inline">
            {penFrame(width, height, seed).map((d) => (
              <path key={d} d={d} />
            ))}
          </g>
          <g data-part="line" className="page:hidden">
            <path d={penLine(width, seed)} />
          </g>
        </svg>
      )}
    </div>
  );
}

export { FixNumber, PenFrame, PenRows, PenStrike, PenWrite, Struck, Tick, TickBox, Wave };
