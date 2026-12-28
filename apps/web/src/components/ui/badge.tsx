/** A small label for a short status or tag. */
import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type * as React from "react";
import { cn } from "@/lib/utils.ts";

const badgeVariants = cva(
  "inline-flex w-fit shrink-0 items-center justify-center gap-1 rounded-sm border border-transparent px-2 py-1 text-xs font-medium whitespace-nowrap",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground",
        secondary: "bg-secondary text-secondary-foreground",
        destructive: "bg-destructive text-destructive-foreground",
        outline: "border-border text-foreground",
        // Something that needs the person soon, without the weight of `destructive`.
        warn: "bg-destructive/10 text-destructive",
        // A number in a circle, e.g. that of a pair of «Найди пары».
        counter:
          "box-border h-6 min-w-6 rounded-full bg-secondary px-1 py-0 text-secondary-foreground",
        // The thing the Learner places now, e.g. the word of «Разложи по группам».
        marker:
          "rounded-lg bg-marker px-4 py-1 text-lg whitespace-normal wrap-break-word text-foreground",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

function Badge({
  className,
  variant,
  asChild = false,
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "span";
  return (
    <Comp data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };
