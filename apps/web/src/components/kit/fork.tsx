/** A choice between forms: a question, then for each answer a branch with a form and an example. */
import type * as React from "react";
import { cn } from "@/lib/utils.ts";

/** The width of the drawing of the lines; it stretches to the width of the branches. */
const WIDTH = 200;

interface ForkBranch {
  /** When to take this branch. */
  label: React.ReactNode;
  form: React.ReactNode;
  /** None when the screen shows the example elsewhere. */
  example?: React.ReactNode;
}

/** Where three branches stand side by side: by the width of the window, or of the fork itself. */
const FIT_CLASSES = {
  window: { root: "", lines: "hidden sm:block", list: "grid-cols-1 sm:grid-cols-3" },
  box: { root: "@container", lines: "hidden @md:block", list: "grid-cols-1 @md:grid-cols-3" },
};

function Fork({
  question,
  branches,
  fit = "window",
}: {
  question: React.ReactNode;
  branches: readonly ForkBranch[];
  /** `box` for a fork in a column narrower than the window. */
  fit?: keyof typeof FIT_CLASSES;
}) {
  // Two branches stand side by side on a phone too. More go one under another there.
  const pair = branches.length === 2;
  return (
    <div data-slot="fork" className={cn("my-2 text-center", FIT_CLASSES[fit].root)}>
      <p className="m-0 font-bold">{question}</p>
      {branches.length <= 3 && (
        <svg
          aria-hidden="true"
          viewBox={`0 0 ${WIDTH} 24`}
          preserveAspectRatio="none"
          className={cn("h-6 w-full text-primary", pair ? "block" : FIT_CLASSES[fit].lines)}
        >
          {branches.map((_, i) => (
            <path
              key={i}
              d={`M${WIDTH / 2} 2L${((i + 0.5) * WIDTH) / branches.length} 22`}
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
      )}
      <ul
        className={cn("m-0 grid list-none gap-2 p-0", pair ? "grid-cols-2" : FIT_CLASSES[fit].list)}
      >
        {branches.map((branch, i) => (
          <li key={i} className="rounded-lg border border-border bg-card p-2 wrap-anywhere">
            <span className="block text-sm text-muted-foreground">{branch.label}</span>
            <span className="block font-bold text-primary">{branch.form}</span>
            {branch.example && <span className="mt-1 block">{branch.example}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

export { Fork };
