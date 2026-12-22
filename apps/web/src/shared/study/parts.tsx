import type * as React from "react";
import type {
  DigestExample,
  DigestMistake,
  DigestTable,
  DigestWord,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table.tsx";
import { Text } from "@/components/ui/text.tsx";
import { cn } from "@/lib/utils.ts";
import { Target } from "./target.tsx";

export const blockDomId = (blockId: string) => `study-${blockId}`;

/** The page of a Digest or a Textbook. On A4 it has no app around it and about three pages per 1200 words. */
export function StudyArticle({ className, ...props }: React.ComponentProps<"article">) {
  return (
    <article
      className={cn(
        "max-w-[48rem] leading-[1.55] text-foreground print:max-w-none print:text-[10.5pt] print:leading-[1.4] print:[print-color-adjust:exact]",
        className,
      )}
      {...props}
    />
  );
}

/** A heading of a part of the page. */
export function StudyHeading({ className, ...props }: React.ComponentProps<typeof Text>) {
  return (
    <Text
      as="h3"
      variant="subheading"
      className={cn(
        "mt-6 mb-2 print:mt-[0.8em] print:mb-[0.3em] print:text-[12pt] print:break-after-avoid",
        className,
      )}
      {...props}
    />
  );
}

/** A paragraph of the study text. */
export function Paragraph({ className, ...props }: React.ComponentProps<typeof Text>) {
  return <Text className={cn("my-4 print:my-[0.2em]", className)} {...props} />;
}

/** The cell of a rule table: a thin frame on every side. */
const CELL =
  "border border-border px-[0.6rem] py-[0.3rem] [overflow-wrap:anywhere] print:px-[0.4em] print:py-[0.05em]";

/** A table whose changing part of the stem is marked by colour and underline. */
export function RuleTable({ table, className }: { table: DigestTable; className?: string }) {
  return (
    <Table
      className={cn(
        "my-2 w-auto max-w-full text-base print:my-[0.3em] print:break-inside-avoid",
        className,
      )}
    >
      <TableHeader>
        <TableRow>
          {table.columns.map((c, i) => (
            <TableHead key={i} className={CELL}>
              {c}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {table.rows.map((row, r) => (
          <TableRow key={r}>
            {row.map((cell, c) => (
              <TableCell key={c} className={cn(CELL, "align-middle")}>
                {cell.segments.map((s, i) =>
                  s.changed ? (
                    // The changed part is coloured and underlined, so it reads without colour too.
                    <mark
                      key={i}
                      className="bg-transparent font-bold text-changed underline decoration-2 underline-offset-2"
                    >
                      <Target text={s.text} />
                    </mark>
                  ) : (
                    <Target key={i} text={s.text} />
                  ),
                )}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** The list of examples or mistakes of a block. */
const LIST = "my-2 pl-5 print:my-[0.2em]";

/** «изучаемый язык → перевод». */
function Example({ example }: { example: DigestExample }) {
  return (
    <li className="mb-1 print:m-0 print:break-inside-avoid">
      <span className="font-semibold">
        <Target text={example.target} />
      </span>
      <span className="mx-[0.4rem] text-muted-foreground" aria-hidden="true">
        →
      </span>
      <span className="text-muted-foreground">{example.translation}</span>
    </li>
  );
}

export function Examples({ examples }: { examples: readonly DigestExample[] }) {
  if (examples.length === 0) return null;
  return (
    <ul className={LIST}>
      {examples.map((e, i) => (
        <Example key={i} example={e} />
      ))}
    </ul>
  );
}

/** «как ошибаются → как правильно»: the mistake is crossed out, the reason comes under it. */
export function Mistakes({ mistakes }: { mistakes: readonly DigestMistake[] }) {
  return (
    <ul className="my-2 list-none p-0 print:my-[0.2em]">
      {mistakes.map((m, i) => (
        <li key={i} className="mb-3 print:m-0 print:break-inside-avoid">
          <s className="text-changed">
            <Target text={m.wrong} hints={false} />
          </s>{" "}
          →{" "}
          <span className="font-semibold">
            <Target text={m.right} />
          </span>
          {m.note && <span className="block text-muted-foreground">{m.note}</span>}
        </li>
      ))}
    </ul>
  );
}

export function Words({ words }: { words: readonly DigestWord[] }) {
  return (
    <dl className="my-2 grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-x-6 gap-y-1 print:my-[0.2em] print:gap-y-0 print:gap-x-[1.5em]">
      {words.map((w, i) => (
        <div key={i}>
          <dt className="inline font-semibold after:font-normal after:content-['_—_']">
            <Target text={w.word} hints={false} />
          </dt>
          <dd className="m-0 inline">
            {w.translation}
            {w.note && <span className="text-muted-foreground"> — {w.note}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}
