/** How to build a phrase: its parts joined by «+», then «→» and what they make. */
import { Fragment } from "react";
import type * as React from "react";
import { cn } from "@/lib/utils.ts";

const CHIP_CLASS = "rounded-lg border px-2 py-1 font-semibold wrap-anywhere";
/** The part that the rule is about, and what the parts make. */
const MAIN_CHIP_CLASS = "border-primary bg-primary text-primary-foreground";
const PLAIN_CHIP_CLASS = "border-border bg-card";

function Formula({
  parts,
  result,
}: {
  parts: readonly { text: React.ReactNode; main: boolean }[];
  result?: React.ReactNode;
}) {
  return (
    <div data-slot="formula" className="my-2 flex flex-wrap items-center gap-2">
      {parts.map((part, i) => (
        <Fragment key={i}>
          {i > 0 && <span className="text-muted-foreground">+</span>}
          <span className={cn(CHIP_CLASS, part.main ? MAIN_CHIP_CLASS : PLAIN_CHIP_CLASS)}>
            {part.text}
          </span>
        </Fragment>
      ))}
      {result && (
        <>
          <span className="text-muted-foreground">→</span>
          <span className={cn(CHIP_CLASS, MAIN_CHIP_CLASS)}>{result}</span>
        </>
      )}
    </div>
  );
}

export { Formula };
