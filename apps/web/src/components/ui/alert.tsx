/** A notice with an optional title and text, in a normal, error, right-answer, wrong-answer or hint look. */
import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";
import { cn } from "@/lib/utils.ts";

const alertVariants = cva("relative box-border w-full rounded-panel border px-4 py-3 text-sm", {
  variants: {
    variant: {
      default: "border-border bg-card text-card-foreground",
      destructive: "border-destructive bg-card text-destructive",
      // The check of an answer: a tint without a frame.
      right: "border-transparent bg-primary/12 text-foreground",
      wrong: "border-transparent bg-destructive/10 text-foreground",
      // Blue words inside, e.g. «Показать перевод», stand on the marker.
      hint: "border-transparent bg-marker text-foreground [--primary:var(--brand-on-marker)]",
    },
  },
  defaultVariants: { variant: "default" },
});

function Alert({
  className,
  variant,
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof alertVariants>) {
  return (
    <div
      data-slot="alert"
      role="alert"
      className={cn(alertVariants({ variant }), className)}
      {...props}
    />
  );
}

function AlertTitle({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="alert-title" className={cn("mb-1 font-bold", className)} {...props} />;
}

function AlertDescription({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="alert-description" className={cn("text-sm", className)} {...props} />;
}

export { Alert, AlertDescription, AlertTitle };
