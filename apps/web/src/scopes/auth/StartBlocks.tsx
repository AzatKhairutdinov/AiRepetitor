/** The blocks of the start page, one part each, so a new block goes between them in StartPage. */
import type * as React from "react";
import { Tick } from "@/components/kit/drawn.tsx";
import { Questions } from "@/components/kit/questions.tsx";
import { Button } from "@/components/ui/button.tsx";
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
import { CalmSheet, ScatteredCards } from "./StartPile.tsx";
import { START_TEXTS } from "./startTexts.ts";

// The space round each block. The red line of the sheet stands in the left one.
const sheetClass =
  "box-border py-12 pr-6 pl-12 page:py-18 page:pr-18 page:pl-24 wide:pr-24 wide:pl-30";

function Heading({ children }: { children: string }) {
  return (
    <Text
      as="h2"
      variant="startHeading"
      className="mb-2 -ml-3 box-border w-fit max-w-full px-3 stroke-marker"
    >
      {children}
    </Text>
  );
}

function TryFree() {
  return (
    <Button asChild size="start">
      <a href="/sign-up">{START_TEXTS.tryFree}</a>
    </Button>
  );
}

/** A list of short points, each with a tick. */
function Ticks({ className, children, ...props }: React.ComponentProps<"ul">) {
  return (
    <ul className={cn("m-0 flex list-none flex-col gap-3 p-0", className)} {...props}>
      {children}
    </ul>
  );
}

function Point({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <Tick className="size-6" />
      <span className="min-w-0">{children}</span>
    </li>
  );
}

export function FirstBlock() {
  const { first, description, noCard } = START_TEXTS;
  // On a wide window the text keeps the left side: the right one is for the drawings.
  return (
    <section
      id="first"
      className={cn(
        sheetClass,
        "wide:flex wide:min-h-156 wide:flex-col wide:justify-center wide:pr-156",
      )}
    >
      <div>
        <Text as="h1" variant="startTitle">
          {first.heading}
        </Text>
        <Text variant="startLead" className="mt-6">
          {`${first.question} ${description}`}
        </Text>
        <Ticks aria-label={first.trialLabel} className="mt-6 mb-8">
          {first.trial.map((point) => (
            <Point key={point}>{point}</Point>
          ))}
        </Ticks>
        <TryFree />
        <Text variant="ruledMuted" className="mt-4">
          {noCard}
        </Text>
      </div>
    </section>
  );
}

export function PileBlock() {
  const { pile } = START_TEXTS;
  return (
    <section id="pile" className={sheetClass}>
      <Heading>{pile.heading}</Heading>
      <Text variant="start" className="mb-8 max-w-180 page:mb-12">
        {pile.lead}
      </Text>
      <div className="grid grid-cols-1 gap-8 page:grid-cols-2 page:gap-x-12 wide:gap-x-18">
        <ScatteredCards />
        <CalmSheet />
      </div>
    </section>
  );
}

export function HowBlock() {
  const { how } = START_TEXTS;
  return (
    <section id="how" className={sheetClass}>
      <Heading>{how.heading}</Heading>
      <Text variant="start" className="mb-8 max-w-180 page:mb-12">
        {how.lead}
      </Text>
      <div className="grid grid-cols-1 gap-8 page:grid-cols-3 page:gap-12">
        {how.steps.map((step, at) => (
          <div key={step.title} className="min-w-0">
            <Text as="span" variant="startNumber" className="mb-4 block">
              {at + 1}
            </Text>
            <Text as="h3" variant="startSubheading">
              {step.title}
            </Text>
            <Text variant="start" className="mt-2">
              {step.text}
            </Text>
          </div>
        ))}
      </div>
    </section>
  );
}

export function OnlyBlock() {
  const { only } = START_TEXTS;
  return (
    <section id="only" className={sheetClass}>
      <div className="grid grid-cols-1 gap-8 page:grid-cols-2 page:gap-x-18">
        <div className="min-w-0">
          <Heading>{only.heading}</Heading>
          <Text variant="start">{only.text}</Text>
        </div>
        <Ticks className="min-w-0">
          {only.ticks.map((tick) => (
            <Point key={tick.lead}>
              <b>{tick.lead}</b> {tick.text}
            </Point>
          ))}
        </Ticks>
      </div>
    </section>
  );
}

/**
 * The product beside a chat with a neural network, one moment in each row. The roles are stated, as
 * some browsers drop those of a table that a narrow window stacks.
 */
export function CompareBlock() {
  const { compare } = START_TEXTS;
  return (
    <section id="why" className={sheetClass}>
      <Heading>{compare.heading}</Heading>
      <Text variant="start" className="mb-6 max-w-180">
        {compare.lead}
      </Text>
      <Table variant="compare" role="table">
        <TableHeader role="rowgroup">
          <TableRow role="row">
            <TableCell role="cell" />
            {compare.columns.map((column) => (
              <TableHead key={column} role="columnheader" scope="col">
                {column}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody role="rowgroup">
          {compare.rows.map((row) => (
            <TableRow key={row.when} role="row">
              <TableHead role="rowheader" scope="row">
                {row.when}
              </TableHead>
              <TableCell role="cell">{row.chat}</TableCell>
              <TableCell role="cell">{row.product}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}

export function QuestionsBlock() {
  const { questions } = START_TEXTS;
  return (
    <section id="qa" className={sheetClass}>
      <Heading>{questions.heading}</Heading>
      <Questions items={questions.list} className="mt-6" />
    </section>
  );
}

export function EndBlock() {
  const { end, noCard } = START_TEXTS;
  return (
    <section id="end" className={sheetClass}>
      <Heading>{end.heading}</Heading>
      <Text variant="start" className="mt-4 max-w-180">
        {end.lead}
      </Text>
      <div className="mt-8">
        <TryFree />
      </div>
      <Text variant="ruledMuted" className="mt-4">
        {noCard}
      </Text>
    </section>
  );
}
