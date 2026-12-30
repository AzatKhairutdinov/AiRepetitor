/** The block of the start page on the progress of a learner between lessons, with its graph. */
import { useEffect, useRef, useState } from "react";
import { handDrawn } from "@/components/kit/doodle-art.ts";
import { PenFrame } from "@/components/kit/drawn.tsx";
import { Text } from "@/components/ui/text.tsx";
import { cn } from "@/lib/utils.ts";
import { Heading, sheetClass } from "./StartBlocks.tsx";
import { whenHalfSeen } from "./startSeen.ts";
import { START_TEXTS } from "./startTexts.ts";

// The graph is laid out 480 by 336. Each lesson is a mark on its axis, and the time after it is
// yellow: its left and right side.
const LESSONS = [40, 170, 300];
const BETWEEN = [
  [64, 166],
  [194, 296],
  [324, 436],
] as const;
// Both lines jump up at a lesson. Then one keeps growing, and the other slides down.
const GROWS = "M40 268L58 236Q110 214 170 200L188 166Q240 142 300 128L318 94Q372 66 440 48";
const SLIDES = "M40 268L58 236Q82 262 170 264L188 232Q212 256 300 256L318 224Q344 248 440 250";

/** A line of the pen, as thick on the screen at every size of the graph. */
function Line({ d, className }: { d: string; className: string }) {
  return (
    <path
      d={handDrawn(d, 1).line}
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      vectorEffect="non-scaling-stroke"
    />
  );
}

/**
 * The progress with and without repeats, lesson by lesson. Its labels stand outside the drawing that
 * shrinks with the graph, so their letters keep their size on a narrow window.
 */
function Graph() {
  const { between } = START_TEXTS;
  const graph = useRef<SVGSVGElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => whenHalfSeen(graph.current!, () => setSeen(true)), []);
  return (
    <svg
      ref={graph}
      role="img"
      aria-label={between.graphLabel}
      className="block aspect-10/7 w-full max-w-120 self-center"
    >
      <svg viewBox="0 0 480 336" width="100%" height="100%">
        {BETWEEN.map(([left, right]) => (
          <path
            key={left}
            className="fill-marker"
            d={handDrawn(`M${left} 26L${right} 22L${right + 3} 280L${left - 2} 284Z`, 2).fill}
          />
        ))}
        <Line d="M16 286L464 286M452 279L464 286L453 293" className="text-primary" />
        {LESSONS.map((x) => (
          <Line key={x} d={`M${x} 278L${x} 294`} className="text-primary" />
        ))}
        {/* With less motion, or with no script, the two lines stand there from the start. */}
        <g
          data-slot="start-lines"
          className={cn(seen ? "animate-graph" : "motion-safe:invisible noscript:visible")}
        >
          <Line d={GROWS} className="text-primary" />
          <Line d={SLIDES} className="text-muted-foreground" />
        </g>
      </svg>
      {/* The places of the labels are per cent of the 480 by 336. */}
      {LESSONS.map((x) => (
        <text
          key={x}
          x={`${x / 4.8}%`}
          y="94.64%"
          textAnchor="middle"
          className="fill-muted-foreground text-sm"
        >
          {between.lesson}
        </text>
      ))}
      <text x="91.67%" y="63.1%" textAnchor="end" className="fill-muted-foreground text-sm">
        {between.without}
      </text>
      <text x="60.42%" y="23.21%" textAnchor="end" className="fill-primary text-sm font-bold">
        {between.withProduct}
      </text>
    </svg>
  );
}

export function ProgressBlock() {
  const { between } = START_TEXTS;
  return (
    <section id="between" className={sheetClass}>
      <PenFrame seed={11} />
      <div className="grid grid-cols-1 gap-8 page:grid-cols-2 page:gap-x-18">
        <div className="min-w-0">
          <Heading>{between.heading}</Heading>
          <Text variant="start">{between.text}</Text>
        </div>
        <Graph />
      </div>
    </section>
  );
}
