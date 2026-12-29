import { pointPieces } from "@airepetitor/formats/phrases";
import type * as React from "react";
import type {
  DigestExample,
  DigestTable,
  DigestWord,
  RuleView,
  RuleViewKind,
  TableCell as Cell,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { Fork } from "@/components/kit/fork.tsx";
import { Formula } from "@/components/kit/formula.tsx";
import { Picture } from "@/components/kit/picture.tsx";
import { Scale } from "@/components/kit/scale.tsx";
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
import { type Run, Target, oneLine, useScript } from "./target.tsx";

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

/** The cell of a rule table: a plain line under it. */
const CELL =
  "border-0 border-b border-border px-2 py-1 first:pl-0 [overflow-wrap:anywhere] print:px-[0.4em] print:py-[0.05em] print:first:pl-[0.4em]";

/** The blue words of the studied language on the marker: paler than elsewhere in the dark theme. */
const BLUE_ON_MARKER = "text-brand-on-marker";

/** The yellow marker behind the letters. */
export function Mark({ className, ...props }: React.ComponentProps<"mark">) {
  return (
    <mark
      className={cn("box-decoration-clone rounded-sm bg-marker text-inherit", className)}
      {...props}
    />
  );
}

/** The yellow marker with the blue words of the studied language. */
const pointed = (children: React.ReactNode) => <Mark className={BLUE_ON_MARKER}>{children}</Mark>;

/** The changing part of a stem: coloured and underlined, so it reads without colour too. */
const changing = (children: React.ReactNode) => (
  <mark className="bg-transparent font-bold text-changed underline decoration-2 underline-offset-2">
    {children}
  </mark>
);

/** The runs of a cell; with `point` its changing part has the yellow marker. */
const cellRuns = (cell: Cell, point: boolean): Run[] =>
  cell.segments.map((s) => ({
    text: s.text,
    mark: s.changed ? (point ? pointed : changing) : undefined,
  }));

/**
 * A table whose changing part of the stem is marked by colour and underline. `view` is for the
 * table of a rule view: its headings follow the script of the study text, and in a `simple` one
 * the marked part is the point of an example, with the yellow marker. `inColumn` is for a table
 * in a column of a wide sheet: its words stay whole, so a table too wide for the column takes the
 * width of the sheet.
 */
export function RuleTable({
  table,
  view,
  inColumn = false,
  className,
}: {
  table: DigestTable;
  view?: RuleViewKind;
  inColumn?: boolean;
  className?: string;
}) {
  const cellClass = cn(CELL, inColumn && "@2xl/sheet:wrap-break-word");
  const headings = oneLine(table.columns);
  /** A row is one line, each of its cells after the heading of its column. */
  const rows = table.rows.map((row) =>
    oneLine(
      row.flatMap((cell, c) => [
        table.columns[c] ?? "",
        cellRuns(cell, false)
          .map((r) => r.text)
          .join(""),
      ]),
    ),
  );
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
            <TableHead key={i} className={cellClass}>
              <Target text={c} line={headings[i]} asWritten={!view} />
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {table.rows.map((row, r) => (
          <TableRow key={r}>
            {row.map((cell, c) => (
              // A cell holds forms of the studied language: they are blue.
              <TableCell key={c} className={cn(cellClass, "align-middle text-primary")}>
                <Target text={cellRuns(cell, view === "simple")} line={rows[r]![2 * c + 1]} />
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** The list of examples or short lines of a block. */
// A dot of the list stands on the line of the text around it.
const LIST = "my-2 pl-4 print:my-[0.2em] print:pl-5";

/** The phrase of an example; `point` puts the marker on its point. */
function Phrase({ example, point }: { example: DigestExample; point: boolean }) {
  const text = point
    ? pointPieces(example.target, example.marked ?? []).map((piece) => ({
        text: piece.text,
        mark: piece.marked ? pointed : undefined,
      }))
    : example.target;
  return <Target text={text} line={{ translation: example.translation }} />;
}

/**
 * «изучаемый язык → перевод», or with `stacked` the translation on its own line and no arrow.
 * `point` puts the marker on the point of the example.
 */
function Example({
  example,
  point,
  stacked,
}: {
  example: DigestExample;
  point: boolean;
  stacked: boolean;
}) {
  return (
    <li className="mb-1 print:m-0 print:break-inside-avoid">
      <span className="font-semibold text-primary">
        <Phrase example={example} point={point} />
      </span>
      {!stacked && (
        <span className="mx-[0.4rem] text-muted-foreground not-print:mx-2" aria-hidden="true">
          →
        </span>
      )}
      <span className={cn("text-muted-foreground", stacked && "block")}>{example.translation}</span>
    </li>
  );
}

export function Examples({
  examples,
  point = false,
  stacked = false,
}: {
  examples: readonly DigestExample[];
  point?: boolean;
  stacked?: boolean;
}) {
  if (examples.length === 0) return null;
  return (
    <ul className={LIST}>
      {examples.map((e, i) => (
        <Example key={i} example={e} point={point} stacked={stacked} />
      ))}
    </ul>
  );
}

/** The example in a branch of a fork: that of the rule with this phrase, if there is one. */
function BranchExample({
  target,
  examples,
}: {
  target: string;
  examples: readonly DigestExample[];
}) {
  const example = examples.find((e) => e.target === target);
  if (!example) return <Target text={target} />;
  return (
    <>
      <span className="text-primary">
        <Phrase example={example} point />
      </span>
      <span className="block text-sm text-muted-foreground">{example.translation}</span>
    </>
  );
}

/**
 * The view of a rule: each part that it has. A table and its formulas stand in one frame.
 * `examples` are those of the rule, which a fork shows in its branches. «Конспект» gives `beside`:
 * the examples that it lists beside the view. Then a fork does not show them again, a picture is
 * small, and each part keeps to the width of its column. With `drawing={false}` no drawing shows.
 */
export function RuleViewParts({
  view,
  examples,
  beside,
  drawing = true,
}: {
  view: RuleView;
  examples: readonly DigestExample[];
  beside?: readonly DigestExample[];
  drawing?: boolean;
}) {
  const script = useScript();
  const { kind, table, formulas, fork, picture, scale } = view;
  const inColumn = beside !== undefined;
  const fit = inColumn ? "box" : "window";
  // Each scheme is one line, so a word of it is translated with all of it in sight.
  const formulaLines = (formulas ?? []).map((f) =>
    oneLine([...f.parts.map((p) => p.text), f.result ?? ""]),
  );
  const forkLines = oneLine(
    fork ? [fork.question, ...fork.branches.flatMap((b) => [b.label, b.form])] : [],
  );
  const pictureLines = oneLine((picture ?? []).flatMap((m) => [m.form, m.caption]));
  const scaleLines = oneLine((scale ?? []).flatMap((s) => [s.form, s.caption]));
  return (
    <div className={table && formulas ? "my-2 rounded-lg border border-border px-2" : undefined}>
      {/* A plain ground, so the grid does not cross the table. */}
      {table && <RuleTable table={table} view={kind} inColumn={inColumn} className="bg-sheet" />}
      {formulas?.map((formula, i) => (
        <Formula
          key={i}
          parts={formula.parts.map((p, j) => ({
            text: <Target text={p.text} line={formulaLines[i]![j]} />,
            main: p.changed,
          }))}
          result={
            formula.result && (
              <Target text={formula.result} line={formulaLines[i]![formula.parts.length]} />
            )
          }
        />
      ))}
      {fork && (
        <Fork
          question={<Target text={fork.question} line={forkLines[0]} />}
          fit={fit}
          branches={fork.branches.map((b, i) => ({
            label: <Target text={b.label} line={forkLines[2 * i + 1]} />,
            form: <Target text={b.form} line={forkLines[2 * i + 2]} />,
            example: beside?.some((e) => e.target === b.example) ? undefined : (
              <BranchExample target={b.example} examples={examples} />
            ),
          }))}
        />
      )}
      {drawing && picture && (
        <Picture
          layout={inColumn ? "row" : "stack"}
          marks={picture.map((m, i) => ({
            place: m.place,
            form: script(m.form),
            caption: script(m.caption),
            shown: {
              form: <Target text={m.form} line={pictureLines[2 * i]} />,
              caption: <Target text={m.caption} line={pictureLines[2 * i + 1]} />,
            },
          }))}
        />
      )}
      {scale && (
        <Scale
          fit={fit}
          steps={scale.map((s, i) => ({
            form: <Target text={s.form} line={scaleLines[2 * i]} />,
            caption: <Target text={s.caption} line={scaleLines[2 * i + 1]} />,
          }))}
        />
      )}
    </div>
  );
}

/** The short lines of a retelling, one under another. */
export function Lines({ lines }: { lines: readonly string[] }) {
  if (lines.length === 0) return null;
  return (
    <ul className={LIST}>
      {lines.map((line, i) => (
        <li key={i} className="mb-1 print:m-0 print:break-inside-avoid">
          <Target text={line} />
        </li>
      ))}
    </ul>
  );
}

/**
 * The columns of a word list: as many as fit; one, for a list that stands in a column itself; or
 * up to three by the width of the sheet.
 */
const WORDS_CLASSES = {
  fill: "grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-x-6 print:gap-x-[1.5em]",
  one: "grid-cols-1",
  three: "grid-cols-1 gap-x-8 @md/sheet:grid-cols-2 @2xl/sheet:grid-cols-3",
  // In one half of an open notebook.
  half: "grid-cols-1 gap-x-6 @5xl/sheet:grid-cols-2",
};

/**
 * Each word with its translation, in columns. The words under the heading of a group take
 * `grouped`: a short dash, written in the text.
 */
export function Words({
  words,
  grouped = false,
  columns = "fill",
}: {
  words: readonly DigestWord[];
  grouped?: boolean;
  columns?: keyof typeof WORDS_CLASSES;
}) {
  return (
    <dl className={cn("my-2 grid gap-y-1 print:my-[0.2em] print:gap-y-0", WORDS_CLASSES[columns])}>
      {words.map((w, i) => (
        <div key={i}>
          <dt
            className={cn(
              "inline font-semibold text-primary",
              !grouped && "after:font-normal after:content-['_—_']",
            )}
          >
            <Target text={w.word} line={{ translation: w.translation }} />
          </dt>
          <dd className="m-0 inline">
            {grouped && " – "}
            {w.translation}
            {w.note && (
              <span className="text-muted-foreground">
                {grouped ? " – " : " — "}
                <Target text={w.note} asWritten />
              </span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
