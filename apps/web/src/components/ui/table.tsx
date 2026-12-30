/** A table with a header, rows and cells in a fixed look. */
import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";
import { cn } from "@/lib/utils.ts";

const tableVariants = cva("w-full border-collapse text-foreground", {
  variants: {
    variant: {
      default: "text-sm",
      // Two answers to the same rows, side by side: the last column is the one to notice. Below
      // 720 px the name of a row stands above its two cells.
      compare: [
        "table-fixed text-base leading-6 wrap-break-word compare:text-lg",
        "[&_:is(th,td)]:px-3 [&_:is(th,td)]:pt-3 [&_:is(th,td)]:pb-2.75 [&_:is(th,td)]:align-top",
        "compare:[&_:is(th,td)]:px-6 compare:[&_tr>:first-child]:pl-0",
        "compare:[&_thead_tr>:first-child]:w-1/4",
        "[&_tr>:last-child]:bg-secondary [&_td:nth-child(2)]:text-muted-foreground",
        "[&_td:last-child]:font-semibold",
        "max-compare:block max-compare:[&_:is(thead,tbody)]:block",
        "max-compare:[&_tr]:grid max-compare:[&_tr]:grid-cols-2",
        // Out of sight but not `hidden`: a screen reader counts this empty cell, so without it each
        // column name moves one column to the left.
        "max-compare:[&_thead_tr>:first-child]:sr-only",
        "max-compare:[&_tr>:nth-child(2)]:pl-0",
        "max-compare:[&_tbody_th]:col-span-2 max-compare:[&_tbody_th]:px-0",
        "max-compare:[&_tbody_th]:pt-6 max-compare:[&_tbody_th]:text-xl",
      ],
    },
  },
  defaultVariants: { variant: "default" },
});

function Table({
  className,
  variant,
  ...props
}: React.ComponentProps<"table"> & VariantProps<typeof tableVariants>) {
  return (
    <table data-slot="table" className={cn(tableVariants({ variant }), className)} {...props} />
  );
}

function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
  return <thead data-slot="table-header" className={cn(className)} {...props} />;
}

function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return <tbody data-slot="table-body" className={cn(className)} {...props} />;
}

function TableFooter({ className, ...props }: React.ComponentProps<"tfoot">) {
  return (
    <tfoot data-slot="table-footer" className={cn("bg-muted font-medium", className)} {...props} />
  );
}

function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
  return (
    <tr data-slot="table-row" className={cn("border-b border-border", className)} {...props} />
  );
}

// The first cell of a row starts on the line of the texts over the table. Paper keeps its padding.
const cellClass = "px-3 py-2 first:pl-0 print:first:pl-3";

/** `row` is the name of a row at its start, quiet beside the cells, e.g. a person of a tense. */
function TableHead({
  className,
  variant = "column",
  ...props
}: React.ComponentProps<"th"> & { variant?: "column" | "row" }) {
  return (
    <th
      data-slot="table-head"
      className={cn(
        cellClass,
        "border-b border-border text-left",
        variant === "row" ? "w-2/5 align-top font-normal text-muted-foreground" : "font-semibold",
        className,
      )}
      {...props}
    />
  );
}

function TableCell({ className, ...props }: React.ComponentProps<"td">) {
  return <td data-slot="table-cell" className={cn(cellClass, "align-top", className)} {...props} />;
}

function TableCaption({ className, ...props }: React.ComponentProps<"caption">) {
  return (
    <caption
      data-slot="table-caption"
      className={cn("mt-2 text-sm text-muted-foreground", className)}
      {...props}
    />
  );
}

export { Table, TableBody, TableCaption, TableCell, TableFooter, TableHead, TableHeader, TableRow };
