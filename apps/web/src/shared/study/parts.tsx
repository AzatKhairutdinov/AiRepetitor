import { pointPieces } from "@airepetitor/formats/phrases";
import type * as React from "react";
import type {
  DigestExample,
  DigestMistake,
  DigestTable,
  DigestWord,
  RuleViewKind,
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

/** The yellow marker behind the letters. */
export function Mark({ className, ...props }: React.ComponentProps<"mark">) {
  return (
    <mark
      className={cn("box-decoration-clone rounded-sm bg-marker text-foreground", className)}
      {...props}
    />
  );
}

/**
 * A table whose changing part of the stem is marked by colour and underline. `view` is for the
 * table of a rule view: its headings follow the script of the study text, and in a `simple` one
 * the marked part is the point of an example, with the yellow marker.
 */
export function RuleTable({
  table,
  view,
  className,
}: {
  table: DigestTable;
  view?: RuleViewKind;
  className?: string;
}) {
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
              {view ? <Target text={c} hints={false} /> : c}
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
                  s.changed && view === "simple" ? (
                    <Mark key={i}>
                      <Target text={s.text} />
                    </Mark>
                  ) : s.changed ? (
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

/** The list of examples or short lines of a block. */
const LIST = "my-2 pl-5 print:my-[0.2em]";

/** «изучаемый язык → перевод». `point` puts the marker on the point of the example. */
function Example({ example, point }: { example: DigestExample; point: boolean }) {
  return (
    <li className="mb-1 print:m-0 print:break-inside-avoid">
      <span className="font-semibold">
        {point ? (
          pointPieces(example.target, example.marked ?? []).map((piece, i) =>
            piece.marked ? (
              <Mark key={i}>
                <Target text={piece.text} />
              </Mark>
            ) : (
              <Target key={i} text={piece.text} />
            ),
          )
        ) : (
          <Target text={example.target} />
        )}
      </span>
      <span className="mx-[0.4rem] text-muted-foreground" aria-hidden="true">
        →
      </span>
      <span className="text-muted-foreground">{example.translation}</span>
    </li>
  );
}

export function Examples({
  examples,
  point = false,
}: {
  examples: readonly DigestExample[];
  point?: boolean;
}) {
  if (examples.length === 0) return null;
  return (
    <ul className={LIST}>
      {examples.map((e, i) => (
        <Example key={i} example={e} point={point} />
      ))}
    </ul>
  );
}

/** The short lines of a retelling, one under another. */
export function Lines({ lines }: { lines: readonly string[] }) {
  if (lines.length === 0) return null;
  return (
    <ul className={LIST}>
      {lines.map((line, i) => (
        <li key={i} className="mb-1 print:m-0 print:break-inside-avoid">
          <Target text={line} hints={false} />
        </li>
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

/**
 * Each word with its translation, in columns. The words under the heading of a group take
 * `grouped`: a short dash, written in the text.
 */
export function Words({
  words,
  grouped = false,
}: {
  words: readonly DigestWord[];
  grouped?: boolean;
}) {
  return (
    <dl className="my-2 grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-x-6 gap-y-1 print:my-[0.2em] print:gap-y-0 print:gap-x-[1.5em]">
      {words.map((w, i) => (
        <div key={i}>
          <dt
            className={cn(
              "inline font-semibold",
              !grouped && "after:font-normal after:content-['_—_']",
            )}
          >
            <Target text={w.word} hints={false} />
          </dt>
          <dd className="m-0 inline">
            {grouped && " – "}
            {w.translation}
            {w.note && (
              <span className="text-muted-foreground">
                {grouped ? " – " : " — "}
                {w.note}
              </span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
