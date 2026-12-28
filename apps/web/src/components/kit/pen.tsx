/** A pen at the bottom right of a page: it draws on the page it holds, and nothing is saved. */
import { type PointerEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils.ts";

/** A place on the drawing, in pixels from its top left corner. */
type Point = readonly [x: number, y: number];

/** The line under a pointer that is still down. */
interface Line {
  pointer: number;
  points: [Point, ...Point[]];
  path: SVGPathElement;
  /** Whether there was a drawing before this line. */
  drawnBefore: boolean;
}

// The pen and the eraser of the design: the filled shapes, the open strokes and the finer hatching.
// The pointer `cursor-pen` of tokens.css draws the same pen.
const PEN = {
  viewBox: "0 0 40 140",
  shapes: "M9 27q0-7 7-7h8q7 0 7 7l.5 66H8.500z M15 20q-1-14 5-14t5 14 M8.500 93h23L22.500 125h-5z",
  lines: "M20 125v9 M31 30q6 1 5 8l-1 18 M9 84h22",
  hatch:
    "M17.0 28.0L30.2 21.5M17.5 32.2L30.2 25.7M16.3 36.4L30.2 29.9M17.4 40.6L30.2 34.1M17.2 44.8L30.2 38.3M16.4 49.0L30.2 42.5M17.7 53.2L30.2 46.7M16.7 57.4L30.2 50.9M16.7 61.6L30.2 55.1M17.7 65.8L30.2 59.3M16.4 70.0L30.2 63.5M17.1 74.2L30.2 67.7M17.4 78.4L30.2 71.9M16.3 82.6L30.2 76.1M20.5 12.0L24.0 9.5M20.5 16.0L24.0 13.5M20.5 20.0L24.0 17.5M18.8 98.0L29.6 94.0M18.8 101.6L28.6 97.6M18.8 105.1L27.6 101.1M18.8 108.7L26.6 104.7M18.8 112.3L25.6 108.3M18.8 115.8L24.6 111.8M11.0 91.5L14.0 85.5M15.0 91.5L18.0 85.5M19.0 91.5L22.0 85.5M23.0 91.5L26.0 85.5M27.0 91.5L30.0 85.5",
};
const ERASER = {
  viewBox: "0 0 48 34",
  shapes: "M5 6q19-3 37 0q2 9 0 18l-1.500 7q-17 2.500-33 0L5 24q-2-9 0-18z",
  lines: "M5 24q18 2.500 37 0 M24 4.500q1.500 10 0 21l-.5 6.500",
  hatch:
    "M8.0 30.5L10.5 25.0M10.7 30.5L13.2 25.0M13.4 30.5L15.9 25.0M16.2 30.5L18.7 25.0M18.9 30.5L21.4 25.0M21.6 30.5L24.1 25.0M24.3 30.5L26.8 25.0M27.0 30.5L29.5 25.0M29.8 30.5L32.3 25.0M32.5 30.5L35.0 25.0M35.2 30.5L37.7 25.0M37.9 30.5L40.4 25.0M26.0 22.5L31.0 9.0M29.4 22.5L34.4 9.0M32.8 22.5L37.8 9.0M36.2 22.5L41.2 9.0",
};

const buttonClass =
  "flex w-11.5 items-center justify-center rounded-xl border-0 bg-transparent p-0 focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-action";
// Where the pen was while it is held: a pale shadow, which turns blue under the pointer.
const shadowClass =
  "fill-border stroke-border opacity-55 group-hover/pen:fill-primary group-hover/pen:stroke-primary";

/** The path of a line through its points, rounded between them; one point alone makes a dot. */
function inkPath([first, ...rest]: readonly [Point, ...Point[]]) {
  const at = ([x, y]: Point) => `${x.toFixed(1)} ${y.toFixed(1)}`;
  const last = rest.pop();
  if (!last) return `M${at(first)}l.1 0`;
  const curves = rest.map((point, i) => {
    const [nextX, nextY] = rest[i + 1] ?? last;
    return `Q${at(point)} ${at([(point[0] + nextX) / 2, (point[1] + nextY) / 2])}`;
  });
  return `M${at(first)}${curves.join("")}L${at(last)}`;
}

/** Whether a key puts the held pen back: an Esc that has not closed a window or a list. */
function putsPenBack({ key, defaultPrevented }: { key: string; defaultPrevented: boolean }) {
  return key === "Escape" && !defaultPrevented;
}

/** The place of a pointer on the drawing. */
function pointOn(layer: Element, at: { clientX: number; clientY: number }): Point {
  const box = layer.getBoundingClientRect();
  return [at.clientX - box.left, at.clientY - box.top];
}

/** The pen or the eraser in the colours of the theme, or its shadow. */
function Drawing({
  art,
  shadow = false,
  className,
}: {
  art: typeof PEN;
  shadow?: boolean;
  className: string;
}) {
  return (
    <svg
      viewBox={art.viewBox}
      aria-hidden="true"
      strokeWidth={shadow ? 2 : 2.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn(
        "block overflow-visible transition-transform duration-200 ease-[cubic-bezier(.3,1.6,.6,1)]",
        shadow ? shadowClass : "fill-card stroke-primary",
        className,
      )}
    >
      <path d={art.shapes} />
      <path d={art.lines} fill="none" />
      {!shadow && <path d={art.hatch} fill="none" strokeWidth={1.3} />}
    </svg>
  );
}

/**
 * The page with a pen at its bottom right. A press on the pen takes it: then the pointer draws on the
 * page, and the page does not react to it. The drawing lasts as long as the part, so its key names
 * the page it belongs to.
 */
function Pen({ children }: { children: ReactNode }) {
  const [held, setHeld] = useState(false);
  const [drawn, setDrawn] = useState(false);
  const layer = useRef<SVGSVGElement>(null);
  const pen = useRef<HTMLButtonElement>(null);
  // The line under the pointer changes on every move, so it goes straight into the page.
  const line = useRef<Line | null>(null);

  const hold = (next: boolean) => {
    line.current = null;
    setHeld(next);
  };

  useEffect(() => {
    if (!held) return;
    const onKey = (event: KeyboardEvent) => {
      if (!putsPenBack(event)) return;
      line.current = null;
      setHeld(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [held]);

  const start = (event: PointerEvent<SVGSVGElement>) => {
    // One line at a time, by the left button, a finger or the tip of a stylus.
    if (!held || line.current || event.button !== 0) return;
    const sheet = event.currentTarget;
    const path = sheet.ownerDocument.createElementNS("http://www.w3.org/2000/svg", "path");
    const points: Line["points"] = [pointOn(sheet, event)];
    path.setAttribute("d", inkPath(points));
    sheet.append(path);
    line.current = { pointer: event.pointerId, points, path, drawnBefore: drawn };
    // The line goes on when the pointer leaves the page.
    sheet.setPointerCapture(event.pointerId);
    setDrawn(true);
  };

  const extend = (event: PointerEvent<SVGSVGElement>) => {
    const current = line.current;
    if (current?.pointer !== event.pointerId) return;
    const moves = event.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const move of moves.length > 0 ? moves : [event.nativeEvent]) {
      const [x, y] = pointOn(event.currentTarget, move);
      const [lastX, lastY] = current.points.at(-1)!;
      if (Math.hypot(x - lastX, y - lastY) >= 1.5) current.points.push([x, y]);
    }
    current.path.setAttribute("d", inkPath(current.points));
  };

  const end = (event: PointerEvent<SVGSVGElement>) => {
    if (line.current?.pointer === event.pointerId) line.current = null;
  };

  // The browser took the pointer for itself, e.g. to scroll with two fingers.
  const drop = (event: PointerEvent<SVGSVGElement>) => {
    const current = line.current;
    if (current?.pointer !== event.pointerId) return;
    current.path.remove();
    setDrawn(current.drawnBefore);
    line.current = null;
  };

  const erase = () => {
    line.current = null;
    // These lines fade and then go; a line drawn meanwhile stays.
    const lines = [...(layer.current?.children ?? [])];
    for (const path of lines) path.classList.add("opacity-0", "transition-opacity", "duration-250");
    setTimeout(() => lines.forEach((path) => path.remove()), 260);
    setDrawn(false);
    pen.current?.focus({ preventScroll: true });
  };

  return (
    <>
      <div className={cn("relative", held && "select-none")}>
        {children}
        {/* Over the bar that sticks on top of «Учебник», under the top menu. */}
        <svg
          ref={layer}
          data-slot="ink"
          aria-hidden="true"
          fill="none"
          strokeWidth={3}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={cn(
            "absolute inset-0 z-30 size-full overflow-hidden stroke-primary print:hidden",
            // While held, one finger draws and two fingers still scroll.
            held ? "cursor-pen touch-pinch-zoom" : "pointer-events-none",
          )}
          onPointerDown={start}
          onPointerMove={extend}
          onPointerUp={end}
          onPointerCancel={drop}
          onLostPointerCapture={end}
        />
      </div>
      {/* On a narrow window the end of the page scrolls above the pen. */}
      <div aria-hidden="true" className="h-24 spread:hidden print:hidden" />
      {/* In the right margin of the sheet; on a narrow window it peeks from the corner. */}
      <div className="fixed right-2.5 -bottom-6.5 z-30 flex flex-col items-center gap-1.5 spread:right-[max(25px,calc(50vw-623px))] spread:bottom-6.5 spread:gap-3.5 print:hidden">
        {drawn && (
          <button
            type="button"
            aria-label="Стереть рисунок"
            onClick={erase}
            className={cn(
              buttonClass,
              "group/rub min-h-11 animate-pop",
              held ? "cursor-pen" : "cursor-pointer",
            )}
          >
            <Drawing
              art={ERASER}
              className="h-7.5 w-10.5 -rotate-10 group-hover/rub:scale-110 group-hover/rub:rotate-6"
            />
          </button>
        )}
        <button
          ref={pen}
          type="button"
          aria-label={held ? "Положить ручку" : "Взять ручку"}
          aria-pressed={held}
          onClick={() => hold(!held)}
          className={cn(
            buttonClass,
            "group/pen h-32 spread:h-36.5",
            held ? "cursor-pen" : "cursor-pointer",
          )}
        >
          <Drawing
            art={PEN}
            shadow={held}
            className={cn(
              "h-29.75 w-8.5 rotate-6 spread:h-35 spread:w-10",
              !held && "group-hover/pen:-translate-y-2.25 group-hover/pen:-rotate-4",
            )}
          />
        </button>
      </div>
    </>
  );
}

export { Pen, inkPath, putsPenBack };
