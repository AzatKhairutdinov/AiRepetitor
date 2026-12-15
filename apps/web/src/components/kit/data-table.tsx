/** A table of rows from a list of columns; with no rows it shows an empty state instead. */
import type * as React from "react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table.tsx";
import { EmptyState } from "./empty-state.tsx";

type Column<Row> = {
  key: string;
  header: React.ReactNode;
  cell: (row: Row) => React.ReactNode;
  /** Which side the column text lines up to; numbers read best on the right. */
  align?: "left" | "right";
};

const alignClass = (column: { align?: "left" | "right" }) =>
  column.align === "right" ? "text-right" : undefined;

function DataTable<Row>({
  columns,
  rows,
  rowKey,
  empty,
  ...props
}: Omit<React.ComponentProps<typeof Table>, "children"> & {
  columns: readonly Column<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  /** The title of the empty state shown when `rows` is empty. */
  empty: React.ReactNode;
}) {
  if (rows.length === 0) return <EmptyState title={empty} />;
  return (
    <Table {...props}>
      <TableHeader>
        <TableRow>
          {columns.map((column) => (
            <TableHead key={column.key} className={alignClass(column)}>
              {column.header}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={rowKey(row)}>
            {columns.map((column) => (
              <TableCell key={column.key} className={alignClass(column)}>
                {column.cell(row)}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export { DataTable };
