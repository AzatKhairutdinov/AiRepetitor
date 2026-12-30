/** A one-line text input. */
import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";
import { cn } from "@/lib/utils.ts";

const inputVariants = cva(
  "box-border w-full min-w-0 border bg-card text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive",
  {
    variants: {
      variant: {
        default: "h-11 rounded-md border-input px-3 py-2 text-sm [font:inherit]",
        // A framed field of the entry sheet.
        entry: "h-12 rounded-md border-field-line px-4 py-2 [font:inherit]",
        // A field as a line to write on, e.g. the search of a drop list.
        line: "h-12 rounded-none border-0 border-b-2 border-transparent bg-transparent px-0 text-base [font:inherit] focus-visible:border-action focus-visible:outline-0",
        // The one field over the cells of a word: the cells show what it holds.
        cells: "absolute inset-0 h-full border-0 p-0 opacity-0",
        // The written answer of a task: a narrow field in the middle.
        answer:
          "max-w-xs self-center rounded-2xl border-2 border-primary/30 px-4 py-3 text-center text-xl font-semibold [font-family:inherit]",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

function Input({
  className,
  type,
  variant,
  ...props
}: React.ComponentProps<"input"> & VariantProps<typeof inputVariants>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(inputVariants({ variant }), className)}
      {...props}
    />
  );
}

export { Input };
