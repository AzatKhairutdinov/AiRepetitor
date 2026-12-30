/** A progress bar for a value from 0 to 100. */
import { cva, type VariantProps } from "class-variance-authority";
import { Progress as ProgressPrimitive } from "radix-ui";
import type * as React from "react";
import { cn } from "@/lib/utils.ts";

const progressVariants = cva("relative w-full overflow-hidden", {
  variants: {
    variant: {
      // A strip drawn by hand, on a track.
      strip: "h-3 bg-grid [clip-path:polygon(0_10%,50%_0,100%_12%,99.6%_90%,50%_100%,0.4%_92%)]",
      // A plain bar with no track, to compare two amounts by their lengths.
      bar: "h-6 rounded-sm",
    },
  },
  defaultVariants: { variant: "strip" },
});

const indicatorVariants = cva("h-full w-full transition-transform", {
  variants: {
    variant: { strip: "", bar: "rounded-sm" },
    // The yellow of the main button, or the blue of the app.
    tone: { action: "bg-action", primary: "bg-primary" },
  },
  defaultVariants: { variant: "strip", tone: "action" },
});

/** A progress indicator. Without a value it shows no fill. */
function Progress({
  className,
  value,
  variant,
  tone,
  ...props
}: React.ComponentProps<typeof ProgressPrimitive.Root> & VariantProps<typeof indicatorVariants>) {
  return (
    <ProgressPrimitive.Root
      data-slot="progress"
      value={value}
      className={cn(progressVariants({ variant }), className)}
      {...props}
    >
      <ProgressPrimitive.Indicator
        data-slot="progress-indicator"
        className={indicatorVariants({ variant, tone })}
        style={{ transform: `translateX(-${100 - (value ?? 0)}%)` }}
      />
    </ProgressPrimitive.Root>
  );
}

export { Progress };
