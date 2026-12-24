import { pointPieces } from "@airepetitor/formats/phrases";
import type * as React from "react";
import type {
  DigestExample,
  DigestMistake,
  DigestTable,
  DigestWord,
  RuleView,
  RuleViewKind,
  TableCell as Cell,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { Correction } from "@/components/kit/correction.tsx";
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
import { Target, useScript } from "./target.tsx";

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
 * The text of a cell. Its changing part is coloured and underlined, so it reads without colour too;
 * with `point` it has the yellow marker instead.
 */
function Segments({ cell, point = false }: { cell: Cell; point?: boolean }) {
  return cell.segments.map((s, i) =>
    s.changed && point ? (
      <Mark key={i}>
        <Target text={s.text} />
      </Mark>
    ) : s.changed ? (
      <mark
        key={i}
        className="bg-transparent font-bold text-changed underline decoration-2 underline-offset-2"
      >
        <Target text={s.text} />
      </mark>
    ) : (
      <Target key={i} text={s.text} />
    ),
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
                <Segments cell={cell} point={view === "simple"} />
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

/** The phrase of an example; `point` puts the marker on its point. */
function Phrase({ example, point }: { example: DigestExample; point: boolean }) {
  if (!point) return <Target text={example.target} />;
  return pointPieces(example.target, example.marked ?? []).map((piece, i) =>
    piece.marked ? (
      <Mark key={i}>
        <Target text={piece.text} />
      </Mark>
    ) : (
      <Target key={i} text={piece.text} />
    ),
  );
}

/** «изучаемый язык → перевод». `point` puts the marker on the point of the example. */
function Example({ example, point }: { example: DigestExample; point: boolean }) {
  return (
    <li className="mb-1 print:m-0 print:break-inside-avoid">
      <span className="font-semibold">
        <Phrase example={example} point={point} />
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
      <Phrase example={example} point />
      <span className="block text-sm text-muted-foreground">{example.translation}</span>
    </>
  );
}

/**
 * The view of a rule: each part that it has. A table and its formulas stand in one frame.
 * `examples` are those of the rule, which a fork shows in its branches.
 */
export function RuleViewParts({
  view,
  examples,
}: {
  view: RuleView;
  examples: readonly DigestExample[];
}) {
  const script = useScript();
  const { kind, table, formulas, fork, picture, scale, corrections } = view;
  return (
    <div className={table && formulas ? "my-2 rounded-lg border border-border px-2" : undefined}>
      {/* A plain ground, so the grid does not cross the table. */}
      {table && <RuleTable table={table} view={kind} className="bg-sheet" />}
      {formulas?.map((formula, i) => (
        <Formula
          key={i}
          parts={formula.parts.map((p) => ({ text: <Target text={p.text} />, main: p.changed }))}
          result={formula.result && <Target text={formula.result} />}
        />
      ))}
      {fork && (
        <Fork
          question={<Target text={fork.question} hints={false} />}
          branches={fork.branches.map((b) => ({
            label: <Target text={b.label} hints={false} />,
            form: <Target text={b.form} />,
            example: <BranchExample target={b.example} examples={examples} />,
          }))}
        />
      )}
      {/* The drawing and its description take plain text, so a picture has no word hints. */}
      {picture && (
        <Picture
          marks={picture.map((m) => ({
            place: m.place,
            form: script(m.form),
            caption: script(m.caption),
          }))}
        />
      )}
      {scale && (
        <Scale
          steps={scale.map((s) => ({
            form: <Target text={s.form} />,
            caption: <Target text={s.caption} hints={false} />,
          }))}
        />
      )}
      {corrections && (
        <Correction
          pairs={corrections.map((c) => ({
            wrong: <Target text={c.wrong} hints={false} />,
            right: <Segments cell={c.right} />,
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
