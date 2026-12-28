import type * as React from "react";
import { cn } from "@/lib/utils.ts";

/**
 * What one sheet holds, in a column. A half of the two sheets grows with its longest word, so a long
 * German word would widen the page: the grid around the column takes no width from what it holds.
 */
export function Column({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div className="grid grid-cols-1">
      <div className={cn("flex flex-col", className)} {...props} />
    </div>
  );
}
