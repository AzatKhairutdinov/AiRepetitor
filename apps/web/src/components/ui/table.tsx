/** A table with a header, rows and cells in a fixed look. */
import type * as React from "react";
import { cn } from "@/lib/utils.ts";

function Table({ className, ...props }: React.ComponentProps<"table">) {
  return (
    <table
      data-slot="table"
      className={cn("w-full border-collapse text-sm text-foreground", className)}
      {...props}
    />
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
  return (
    <td data-slot="table-cell" className={cn(cellClass, "align-top", className)} {...props} />
  );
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
