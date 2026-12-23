/** A one-line text input. */
import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";
import { cn } from "@/lib/utils.ts";

const inputVariants = cva(
  "box-border w-full min-w-0 border bg-card text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive",
  {
    variants: {
      variant: {
        default: "h-10 rounded-md border-input px-3 py-2 text-sm [font:inherit]",
        // The written answer of a task: a narrow field in the middle.
        answer:
          "max-w-xs self-center rounded-2xl border-2 border-primary/30 px-5 py-3 text-center text-xl font-semibold [font-family:inherit]",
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
