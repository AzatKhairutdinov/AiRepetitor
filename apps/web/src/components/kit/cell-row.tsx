/** A row of square letter cells that never wraps: a long word makes all cells and letters smaller. */
import type * as React from "react";
import { cn } from "@/lib/utils.ts";

/** The layout of the row. `PenRows` of drawn.tsx takes it, so its line lies on the same cells. */
const cellRowClass = "flex w-full min-w-0 items-start";

/** The row of the cells: as wide as its column, never wider. */
function CellRow({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="cell-row" className={cn(cellRowClass, className)} {...props} />;
}

/**
 * A square cell of 48 px, or a smaller one when the row is full: all cells of a row share its width,
 * with no least size. The letter follows the width of its cell, up to its usual size. The borders of
 * two cells that stand side by side lie on each other.
 */
function Cell({
  marked = false,
  children,
  ...props
}: Omit<React.ComponentProps<"span">, "className"> & {
  /** The yellow marker lies in the cell of a right answer. */
  marked?: boolean;
}) {
  return (
    <span
      data-slot="cell"
      className={cn(
        "@container -mr-px box-border flex aspect-square max-w-12 min-w-0 flex-1 border border-foreground",
        marked && "bg-marker",
      )}
      {...props}
    >
      {/* 60cqi of a full cell is more than the usual size, and «dž» fits a small one. */}
      <span className="flex min-w-0 flex-1 items-center justify-center text-[length:min(1.25rem,60cqi)] leading-none font-bold">
        {children}
      </span>
    </span>
  );
}

export { Cell, CellRow, cellRowClass };
