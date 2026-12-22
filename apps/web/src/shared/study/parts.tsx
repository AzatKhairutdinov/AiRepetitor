import type * as React from "react";
import type {
  DigestExample,
  DigestMapItem,
  DigestMistake,
  DigestTable,
  DigestWord,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible.tsx";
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

/**
 * The classes of one branch colour. Tailwind reads whole class names from the source, so each of
 * the seven groups is written out, with no name built from a number.
 */
const GROUPS = [
  {
    node: "border-group-1 bg-[color-mix(in_srgb,var(--group-1)_8%,transparent)] hover:bg-group-1 focus-visible:bg-group-1",
    block: "border-group-1",
    trigger: "text-group-1 focus-visible:outline-group-1",
    text: "text-group-1",
  },
  {
    node: "border-group-2 bg-[color-mix(in_srgb,var(--group-2)_8%,transparent)] hover:bg-group-2 focus-visible:bg-group-2",
    block: "border-group-2",
    trigger: "text-group-2 focus-visible:outline-group-2",
    text: "text-group-2",
  },
  {
    node: "border-group-3 bg-[color-mix(in_srgb,var(--group-3)_8%,transparent)] hover:bg-group-3 focus-visible:bg-group-3",
    block: "border-group-3",
    trigger: "text-group-3 focus-visible:outline-group-3",
    text: "text-group-3",
  },
  {
    node: "border-group-4 bg-[color-mix(in_srgb,var(--group-4)_8%,transparent)] hover:bg-group-4 focus-visible:bg-group-4",
    block: "border-group-4",
    trigger: "text-group-4 focus-visible:outline-group-4",
    text: "text-group-4",
  },
  {
    node: "border-group-5 bg-[color-mix(in_srgb,var(--group-5)_8%,transparent)] hover:bg-group-5 focus-visible:bg-group-5",
    block: "border-group-5",
    trigger: "text-group-5 focus-visible:outline-group-5",
    text: "text-group-5",
  },
  {
    node: "border-group-6 bg-[color-mix(in_srgb,var(--group-6)_8%,transparent)] hover:bg-group-6 focus-visible:bg-group-6",
    block: "border-group-6",
    trigger: "text-group-6 focus-visible:outline-group-6",
    text: "text-group-6",
  },
  {
    node: "border-group-7 bg-[color-mix(in_srgb,var(--group-7)_8%,transparent)] hover:bg-group-7 focus-visible:bg-group-7",
    block: "border-group-7",
    trigger: "text-group-7 focus-visible:outline-group-7",
    text: "text-group-7",
  },
] as const;

export type Group = (typeof GROUPS)[number];

/** Branch colours, in map order; a block takes the colour of its branch. */
const group = (i: number): Group => GROUPS[i % GROUPS.length]!;

/** The colour of each block's branch; a block missing from the map gets the next free colour. */
export function branchColors(
  map: readonly DigestMapItem[],
  blockIds: readonly string[],
): Map<string, Group> {
  const colors = new Map(map.map((item, i) => [item.blockId, group(i)]));
  let next = map.length;
  for (const id of blockIds) if (!colors.has(id)) colors.set(id, group(next++));
  return colors;
}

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

/** The map: each branch leads to its block. */
export function StudyMap({
  items,
  colors,
  onSelect,
}: {
  items: readonly DigestMapItem[];
  colors: ReadonlyMap<string, Group>;
  onSelect: (blockId: string) => void;
}) {
  return (
    <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
      {items.map((item) => (
        <li key={item.blockId}>
          <a
            className={cn(
              "inline-flex min-h-10 items-center rounded-full border-[1.5px] px-3 py-[0.4rem] font-semibold text-foreground no-underline hover:text-background focus-visible:text-background print:min-h-0 print:bg-transparent print:px-[0.5em] print:py-[0.1em]",
              colors.get(item.blockId)?.node,
            )}
            href={`#${blockDomId(item.blockId)}`}
            onClick={(e) => {
              e.preventDefault();
              onSelect(item.blockId);
            }}
          >
            {item.title}
          </a>
        </li>
      ))}
    </ul>
  );
}

/** A block that folds under its heading; print always shows it open. */
export function StudyBlock({
  id,
  title,
  color,
  open,
  onToggle,
  children,
}: {
  id: string;
  title: string;
  color: Group;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <Collapsible asChild open={open} onOpenChange={onToggle}>
      <section
        id={blockDomId(id)}
        className={cn(
          "my-5 scroll-mt-4 border-l-3 pl-4 print:my-[0.6em] print:pl-[0.6em]",
          color.block,
        )}
      >
        <Text
          as="h4"
          className="mb-2 text-[1.1rem] font-bold print:mb-[0.2em] print:text-[11pt] print:break-after-avoid"
        >
          <CollapsibleTrigger
            className={cn(
              "group/trigger m-0 inline-flex min-h-8 cursor-pointer appearance-none items-baseline gap-2 border-0 bg-transparent p-0 [font:inherit] focus-visible:outline-2 focus-visible:outline-offset-2 print:min-h-0",
              color.trigger,
            )}
          >
            <span
              className="inline-block transition-transform duration-150 group-data-[state=open]/trigger:rotate-90 print:hidden"
              aria-hidden="true"
            >
              ▸
            </span>
            {title}
          </CollapsibleTrigger>
        </Text>
        {/* Kept in the page when folded, so print can show it. forceMount keeps it mounted but does not hide it: the class does. */}
        <CollapsibleContent forceMount className="data-[state=closed]:hidden print:block!">
          {children}
        </CollapsibleContent>
      </section>
    </Collapsible>
  );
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
