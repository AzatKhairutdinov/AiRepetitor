/** The blocks of the start page, one part each, so a new block goes between them in StartPage. */
import { type ComponentProps, type ReactNode, useState } from "react";
import { Doodles } from "@/components/kit/doodles.tsx";
import { PenFrame, Tick } from "@/components/kit/drawn.tsx";
import { Glass } from "@/components/kit/glass.tsx";
import { Questions } from "@/components/kit/questions.tsx";
import { Slider } from "@/components/kit/slider.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Progress } from "@/components/ui/progress.tsx";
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
import { StartCartoon } from "./StartCartoon.tsx";
import { CalmSheet, ScatteredCards } from "./StartPile.tsx";
import { START_TEXTS } from "./startTexts.ts";
import { tutorWeek } from "./startWeek.ts";

// The space round each block. The red line of the sheet stands in the left one, and the drawings of
// a block stand in it too.
export const sheetClass =
  "relative isolate box-border py-12 pr-6 pl-12 page:py-18 page:pr-18 page:pl-24 wide:pr-24 wide:pl-30";

export function Heading({ children }: { children: string }) {
  return (
    <Text as="h2" variant="startHeading" className="mb-2 -ml-3 w-fit max-w-full">
      <span className="marker-lines px-3">{children}</span>
    </Text>
  );
}

/** The line or two under the heading of a block. */
export function Lead({ children }: { children: string }) {
  return (
    <Text variant="start" className="mb-8 max-w-180 page:mb-12">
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
function Ticks({ className, children, ...props }: ComponentProps<"ul">) {
  return (
    <ul className={cn("m-0 flex list-none flex-col gap-3 p-0", className)} {...props}>
      {children}
    </ul>
  );
}

function Point({ children }: { children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <Tick className="size-6" />
      <span className="min-w-0">{children}</span>
    </li>
  );
}

/** The first screen; a `moment` of the cartoon, in seconds, stops it there. */
export function FirstBlock({ moment }: { moment?: number }) {
  const { first, description, noCard } = START_TEXTS;
  // On a wide window the text keeps the left side: the right one is for the drawings. Of those, the
  // patch of the day stands in the top right corner, and the cartoon below it. A narrower window has
  // the cartoon under the button and its caption.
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
      <StartCartoon moment={moment} />
      <Doodles screen="start" place="top" />
    </section>
  );
}

export function PileBlock() {
  const { pile } = START_TEXTS;
  return (
    <section id="pile" className={sheetClass}>
      <PenFrame seed={2} />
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
      <PenFrame seed={3} />
      <Heading>{how.heading}</Heading>
      <Lead>{how.lead}</Lead>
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
      <PenFrame seed={5} />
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

/** The calculator of a tutor: the time of the lessons of a week, now and with the product. */
export function TutorBlock() {
  const { tutor } = START_TEXTS;
  const [values, setValues] = useState(tutor.start);
  const week = tutorWeek(values);
  const set = (key: keyof typeof values) => (value: number) =>
    setValues((before) => ({ ...before, [key]: value }));
  return (
    <section id="tutor" className={sheetClass}>
      <PenFrame seed={7} />
      <Heading>{tutor.heading}</Heading>
      <Text variant="start" className="mb-8 max-w-180 page:mb-12">
        {tutor.lead}
      </Text>
      <div className="grid grid-cols-1 gap-8 page:grid-cols-2 page:gap-x-18">
        <div className="flex min-w-0 flex-col gap-6">
          <Slider
            label={tutor.classes}
            valueText={week.classes}
            min={1}
            max={20}
            value={values.classes}
            onValueChange={set("classes")}
          />
          <Slider
            label={tutor.lessonsEach}
            valueText={week.lessonsEach}
            min={1}
            max={5}
            value={values.lessonsPerWeek}
            onValueChange={set("lessonsPerWeek")}
          />
          <Slider
            label={tutor.minutesEach}
            valueText={week.minutesEach}
            min={15}
            max={120}
            step={5}
            value={values.minutes}
            onValueChange={set("minutes")}
          />
          <Text variant="ruledMuted">{tutor.oneLearner}</Text>
        </div>
        <Glass aria-live="polite" className="min-w-0 self-start px-4 py-6 page:p-8">
          <div className="mb-2 flex justify-between gap-4">
            <span className="min-w-0">{tutor.now}</span>
            <b className="whitespace-nowrap">{week.now}</b>
          </div>
          {/* The bars only draw the two times written above them. */}
          <Progress variant="bar" tone="primary" value={100} aria-hidden="true" />
          <div className="mt-6 mb-2 flex justify-between gap-4">
            <span className="min-w-0">{tutor.withProduct}</span>
            <b className="whitespace-nowrap">{week.withProduct}</b>
          </div>
          <Progress variant="bar" value={week.share} aria-hidden="true" />
          <Text variant="start" className="mt-6">
            {tutor.saved}
          </Text>
          <Text variant="startSum">{week.saved}</Text>
          <Text variant="ruledMuted" className="mt-2">
            {tutor.estimate}
          </Text>
        </Glass>
      </div>
      <Button asChild variant="link" size="wrap" className="mt-8 -ml-3">
        <a href="/sign-up/tutor">{tutor.action}</a>
      </Button>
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
      <PenFrame seed={8} />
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
      <PenFrame seed={9} />
      <Heading>{questions.heading}</Heading>
      <Questions items={questions.list} className="mt-6" />
    </section>
  );
}

export function EndBlock() {
  const { end, noCard } = START_TEXTS;
  return (
    <section id="end" className={sheetClass}>
      <PenFrame seed={10} />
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
