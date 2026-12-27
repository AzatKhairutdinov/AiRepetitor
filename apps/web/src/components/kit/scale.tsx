/** A scale from the most to the least: each step has a form and a caption under a fading line. */
import type * as React from "react";
import { cn } from "@/lib/utils.ts";

/** From the strongest tone to the faintest one. The text stays on the plain ground. */
const TONE_CLASSES = [
  "border-primary",
  "border-primary/80",
  "border-primary/60",
  "border-primary/40",
  "border-primary/25",
  "border-primary/12",
];

/** The tones spread over the steps: the first is the strongest, the last is the faintest. */
const tone = (step: number, steps: number) =>
  TONE_CLASSES[Math.round((step * (TONE_CLASSES.length - 1)) / Math.max(steps - 1, 1))];

/** Left to right from a width of the window, or of the scale itself; else top to bottom. */
const FIT_CLASSES = {
  window: { root: "", list: "sm:flex-row", step: "sm:border-t-8 sm:border-l-0 sm:pl-0" },
  box: { root: "@container", list: "@md:flex-row", step: "@md:border-t-8 @md:border-l-0 @md:pl-0" },
};

function Scale({
  steps,
  fit = "window",
}: {
  steps: readonly { form: React.ReactNode; caption: React.ReactNode }[];
  /** `box` for a scale in a column narrower than the window. */
  fit?: keyof typeof FIT_CLASSES;
}) {
  return (
    <div className={FIT_CLASSES[fit].root}>
      <ol
        data-slot="scale"
        className={cn("my-2 flex list-none flex-col gap-1 p-0", FIT_CLASSES[fit].list)}
      >
        {steps.map((step, i) => (
          <li
            key={i}
            className={cn(
              "flex-1 border-l-8 py-1 pl-3 wrap-anywhere",
              FIT_CLASSES[fit].step,
              tone(i, steps.length),
            )}
          >
            <span className="block font-bold">{step.form}</span>
            <span className="block text-sm text-muted-foreground">{step.caption}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

export { Scale };
