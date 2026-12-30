/** The example lesson of the start page: one ready lesson in each language. It all stays in the page. */
import type * as React from "react";
import { useState } from "react";
import { CircledButton } from "@/components/kit/circled.tsx";
import { PenFrame } from "@/components/kit/drawn.tsx";
import { Glass } from "@/components/kit/glass.tsx";
import { UnderlineTabs } from "@/components/kit/underline-tabs.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Text } from "@/components/ui/text.tsx";
import { Heading, Lead, sheetClass } from "./StartBlocks.tsx";
import { START_TEXTS } from "./startTexts.ts";

const { demo } = START_TEXTS;
const PARTS = Object.entries(demo.parts).map(([id, name]) => ({ id, name }));

type Lesson = (typeof demo.lessons)[number];

/** The left side of the box, under a heading with the marker. */
function Side({ heading, children }: { heading: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <Text as="h3" variant="title" className="mb-4 -ml-2 w-fit max-w-full wrap-break-word">
        <span className="marker-lines px-2">{heading}</span>
      </Text>
      {children}
    </div>
  );
}

/** Texts in the language of the lesson, each with its translation under it. */
function Pairs({
  pairs,
  code,
}: {
  pairs: readonly { text: string; translation: string }[];
  code: string;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {pairs.map((pair) => (
        <Text key={pair.text} variant="start">
          <b lang={code} className="block font-semibold text-primary">
            {pair.text}
          </b>
          <span className="block text-muted-foreground">{pair.translation}</span>
        </Text>
      ))}
    </div>
  );
}

/** The task of a lesson: the right answer fills the gap, a wrong one gets its hint. */
function Exercise({
  lesson: { code, exercise },
  picked,
  onPick,
}: {
  lesson: Lesson;
  picked: number | undefined;
  onPick: (at: number) => void;
}) {
  const answer = picked === undefined ? undefined : exercise.answers[picked];
  return (
    <>
      <Side heading={demo.exerciseHeading}>
        <Text variant="title" className="wrap-break-word">
          <span lang={code}>
            {exercise.before}{" "}
            <span className="inline-block min-w-24 border-b-2 border-primary text-center">
              {answer && !answer.why ? answer.text : demo.gap}
            </span>
            {exercise.after}
          </span>
        </Text>
        <Text variant="start" className="mt-2 text-muted-foreground">
          {exercise.translation}
        </Text>
      </Side>
      {/* Room for the circles that are drawn round the answers. */}
      <div className="flex min-w-0 flex-col items-start gap-2 px-3.5">
        {exercise.answers.map(({ text, why }, at) => (
          <CircledButton
            key={text}
            type="button"
            lang={code}
            mark={picked !== at ? "none" : why ? "wrong" : "right"}
            aria-pressed={picked === at}
            onClick={() => onPick(at)}
          >
            {text}
          </CircledButton>
        ))}
        {/* It stays on the page while empty, so a screen reader reads what comes into it. */}
        <Text role="status" variant="start" className="min-h-12">
          {answer && (answer.why || demo.right)}
        </Text>
      </div>
    </>
  );
}

export function DemoBlock() {
  const [language, setLanguage] = useState(0);
  const [part, setPart] = useState("notes");
  const [picked, setPicked] = useState<number>();
  const lesson = demo.lessons[language]!;

  return (
    <section id="demo" className={sheetClass}>
      <PenFrame seed={4} />
      <Heading>{demo.heading}</Heading>
      <Lead>{demo.lead}</Lead>
      <div role="group" aria-label={demo.languagesLabel} className="mb-6 flex flex-wrap gap-2">
        {demo.lessons.map(({ language: name, code }, at) => (
          <Button
            key={code}
            type="button"
            variant={at === language ? "default" : "outline"}
            size="wrap"
            aria-pressed={at === language}
            onClick={() => {
              setLanguage(at);
              setPicked(undefined);
            }}
          >
            {name}
          </Button>
        ))}
      </div>
      <div className="mb-6">
        <UnderlineTabs
          label={demo.partsLabel}
          tabs={PARTS}
          value={part}
          onChange={(id) => {
            setPart(id);
            setPicked(undefined);
          }}
        />
      </div>
      <Glass className="box-border grid min-h-66 grid-cols-1 items-start gap-8 px-4 py-6 page:grid-cols-2 page:gap-x-18 page:gap-y-12 page:p-8">
        {part === "notes" && (
          <>
            <Side heading={lesson.heading}>
              <Text variant="start">{lesson.rule}</Text>
            </Side>
            <Pairs pairs={lesson.examples} code={lesson.code} />
          </>
        )}
        {part === "words" && (
          <>
            <Side heading={demo.wordsHeading}>
              <Text variant="start">{demo.wordsText}</Text>
            </Side>
            <Pairs pairs={lesson.words} code={lesson.code} />
          </>
        )}
        {part === "exercise" && <Exercise lesson={lesson} picked={picked} onPick={setPicked} />}
      </Glass>
    </section>
  );
}
