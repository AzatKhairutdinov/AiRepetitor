/** Text with one of the fixed looks, as a paragraph, a span or a heading. */
import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";
import { cn } from "@/lib/utils.ts";

const textVariants = cva("m-0", {
  variants: {
    variant: {
      body: "text-base text-foreground",
      small: "text-sm text-foreground",
      muted: "text-sm text-muted-foreground",
      title: "text-2xl font-semibold text-foreground",
      heading: "text-xl font-semibold text-foreground",
      subheading: "text-lg font-semibold text-foreground",
    },
  },
  defaultVariants: { variant: "body" },
});

/** Text with one of the fixed looks. `as` picks the tag, so a heading keeps its level. */
function Text({
  as: Tag = "p",
  variant,
  className,
  ...props
}: React.ComponentProps<"p"> &
  VariantProps<typeof textVariants> & {
    as?: "p" | "span" | "div" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
  }) {
  return <Tag data-slot="text" className={cn(textVariants({ variant }), className)} {...props} />;
}

export { Text, textVariants };
