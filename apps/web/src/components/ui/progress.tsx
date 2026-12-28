/** A progress bar for a value from 0 to 100. */
import { Progress as ProgressPrimitive } from "radix-ui";
import type * as React from "react";
import { cn } from "@/lib/utils.ts";

/** A progress indicator. Without a value it shows no fill. */
function Progress({
  className,
  value,
  ...props
}: React.ComponentProps<typeof ProgressPrimitive.Root>) {
  return (
    <ProgressPrimitive.Root
      data-slot="progress"
      value={value}
      // A strip drawn by hand, filled with the yellow of the main button.
      className={cn(
        "relative h-3 w-full overflow-hidden bg-grid [clip-path:polygon(0_10%,50%_0,100%_12%,99.6%_90%,50%_100%,0.4%_92%)]",
        className,
      )}
      {...props}
    >
      <ProgressPrimitive.Indicator
        data-slot="progress-indicator"
        className="h-full w-full bg-action transition-transform"
        style={{ transform: `translateX(-${100 - (value ?? 0)}%)` }}
      />
    </ProgressPrimitive.Root>
  );
}

export { Progress };
