/** Common mistakes as «было → надо»: the wrong phrase crossed out, the right one beside it. */
import type * as React from "react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table.tsx";

function Correction({
  pairs,
}: {
  pairs: readonly { wrong: React.ReactNode; right: React.ReactNode }[];
}) {
  return (
    <Table className="my-2 text-base wrap-anywhere">
      <TableHeader>
        <TableRow>
          <TableHead>Было</TableHead>
          <TableHead>Надо</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {pairs.map((pair, i) => (
          <TableRow key={i} className="print:break-inside-avoid">
            <TableCell>
              <s className="text-changed">{pair.wrong}</s>
            </TableCell>
            <TableCell className="font-semibold">{pair.right}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export { Correction };
