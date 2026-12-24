/** A choice between forms: a question, then for each answer a branch with a form and an example. */
import type * as React from "react";
import { cn } from "@/lib/utils.ts";

/** The width of the drawing of the lines; it stretches to the width of the branches. */
const WIDTH = 200;

export interface ForkBranch {
  /** When to take this branch. */
  label: React.ReactNode;
  form: React.ReactNode;
  example: React.ReactNode;
}

function Fork({
  question,
  branches,
}: {
  question: React.ReactNode;
  branches: readonly ForkBranch[];
}) {
  // Two branches stand side by side on a phone too. More go one under another there.
  const pair = branches.length === 2;
  return (
    <div data-slot="fork" className="my-2 text-center">
      <p className="m-0 font-bold">{question}</p>
      {branches.length <= 3 && (
        <svg
          aria-hidden="true"
          viewBox={`0 0 ${WIDTH} 24`}
          preserveAspectRatio="none"
          className={cn("h-6 w-full text-primary", pair ? "block" : "hidden sm:block")}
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
        className={cn(
          "m-0 grid list-none gap-2 p-0",
          pair ? "grid-cols-2" : "grid-cols-1 sm:grid-cols-3",
        )}
      >
        {branches.map((branch, i) => (
          <li key={i} className="rounded-lg border border-border bg-card p-2 wrap-anywhere">
            <span className="block text-sm text-muted-foreground">{branch.label}</span>
            <span className="block font-bold text-primary">{branch.form}</span>
            <span className="mt-1 block">{branch.example}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export { Fork };
