/** A see-through surface that blurs what is behind it; it turns solid where the device asks for that. */
import type * as React from "react";
import { cn } from "@/lib/utils.ts";

/**
 * The look of glass, for a part that draws its own box, such as a list of the menu. Keep glass surfaces
 * small, so that scroll stays smooth on a phone. Blue text on glass needs `bg-glass-strong` behind it.
 */
const glassClass =
  "glass-text border border-glass-line bg-glass shadow-glass backdrop-blur-glass backdrop-saturate-170";

function Glass({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div data-slot="glass" className={cn(glassClass, "rounded-panel", className)} {...props} />
  );
}

export { Glass, glassClass };
