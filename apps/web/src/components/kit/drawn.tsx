/** The hand-drawn marks of the notebook: the wave under a word, the tick, the box and the red corrections. */
import type * as React from "react";
import { cn } from "@/lib/utils.ts";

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

export { FixNumber, Struck, Tick, TickBox, Wave };
