/** A box of plain paper with a thin line round it, for a part that the screens once drew as glass. */
import type * as React from "react";
import { cn } from "@/lib/utils.ts";

/** The look of the box, for a part that draws its own, such as a panel beside a text. */
const glassClass = "border border-border bg-card text-card-foreground shadow-glass";

function Glass({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div data-slot="glass" className={cn(glassClass, "rounded-panel", className)} {...props} />
  );
}

export { Glass, glassClass };
