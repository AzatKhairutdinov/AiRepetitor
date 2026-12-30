/** The notebook of the start page that grows with each lesson a visitor picks. It saves nothing. */
import type * as React from "react";
import { useState } from "react";
import { PenFrame } from "@/components/kit/drawn.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Text } from "@/components/ui/text.tsx";
import { cn } from "@/lib/utils.ts";
import { Heading, Lead, sheetClass } from "./StartBlocks.tsx";
import { START_TEXTS } from "./startTexts.ts";

const { grow } = START_TEXTS;

/** How many lessons the notebook holds before a visitor picks. */
const FIRST_COUNT = 2;

const listClass = "m-0 mt-4 list-none border-t border-border p-0";

/** One line of the notebook. The lines of the last lesson light up as they come. */
function Line({ fresh, children }: { fresh: boolean; children: React.ReactNode }) {
  return (
    <li
      className={cn(
        "box-border flex min-h-12 items-center border-b border-border py-2",
        fresh && "animate-new-row",
      )}
    >
      <span className="min-w-0">{children}</span>
    </li>
  );
}

export function GrowBlock() {
  const [count, setCount] = useState(FIRST_COUNT);
  const passed = grow.lessons.slice(0, count);
  const lines = (part: "rules" | "words") =>
    passed.flatMap((lesson, at) => lesson[part].map((text) => ({ text, fresh: at === count - 1 })));

  return (
    <section id="grow" className={sheetClass}>
      <PenFrame seed={6} />
      <Heading>{grow.heading}</Heading>
      <Lead>{grow.lead}</Lead>
      <Text as="h3" variant="startSubheading" className="mb-3">
        {grow.choose}
      </Text>
      <div role="group" aria-label={grow.chooseLabel} className="mb-6 flex flex-wrap gap-2">
        {grow.lessons.map((lesson, at) => (
          <Button
            key={lesson.name}
            type="button"
            variant={at + 1 === count ? "default" : "outline"}
            size="icon"
            aria-pressed={at + 1 === count}
            onClick={() => setCount(at + 1)}
          >
            {at + 1}
          </Button>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-8 page:grid-cols-2 page:gap-x-18 page:gap-y-12">
        <div className="min-w-0">
          <Text as="h3" variant="startSubheading">
            {grow.rulesTitle}
          </Text>
          <ul className={listClass}>
            {lines("rules").map(({ text, fresh }) => (
              <Line key={text} fresh={fresh}>
                {text}
              </Line>
            ))}
          </ul>
        </div>
        <div className="min-w-0">
          <Text as="h3" variant="startSubheading">
            {grow.wordsTitle}
          </Text>
          <ul className={cn(listClass, "grid grid-cols-2 gap-x-4 page:gap-x-6")}>
            {lines("words").map(({ text, fresh }) => (
              <Line key={text} fresh={fresh}>
                <b lang={grow.code} className="font-semibold text-primary">
                  {text}
                </b>
              </Line>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
