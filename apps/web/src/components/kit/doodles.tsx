/** Quiet pen doodles of the day on a sheet: in its margin, at its top or bottom corner and in its squares while it waits. */
import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils.ts";
import {
  compose,
  corner,
  type Doodle,
  hatching,
  quiet,
  startPatch,
  today,
  U,
} from "./doodle-art.ts";

// The number of a screen or of a step of the entry goes into the seed, so two differ on one day.
const SCREENS = {
  lesson: 1,
  textbook: 2,
  dictionary: 3,
  break: 4,
  result: 5,
  homework: 6,
  trainer: 7,
  signIn: 8,
  language: 9,
  files: 10,
  exampleWords: 11,
  exampleRule: 12,
  wait: 13,
  start: 14,
} as const;

type Screen = keyof typeof SCREENS;
// "entry" and "example" are for the sheet of the entry, which has a strip and no margin on a phone.
// "top" is for the first screen of the start page.
type Place = "margin" | "corner" | "both" | "entry" | "example" | "top";
type Placed = Doodle & { place: "margin" | "strip" | "corner" | "top" };

const seedOf = (screen: Screen) => Math.abs(today()) * 61 + SCREENS[screen];

/** How strong the pen is at each place; the strip of the entry and the top have the full pen. */
const OPACITY_CLASS = {
  margin: "opacity-62",
  strip: undefined,
  corner: "opacity-75",
  top: undefined,
} as const;

/** The screens that have shown their doodles in this visit: from then on they show them at once. */
const shown = new Set<Screen>();

/** What a doodle may not lie under or over, besides text and filled panels. */
const CONTENT = "button, input, select, textarea, a[href], table, img, svg, canvas, video, iframe";

/** Whether the element shows a panel of its own: a fill or a frame. A single line is not one. */
const isPanel = (style: CSSStyleDeclaration) =>
  style.backgroundColor !== "rgba(0, 0, 0, 0)" ||
  style.backgroundImage !== "none" ||
  [
    style.borderTopWidth,
    style.borderRightWidth,
    style.borderBottomWidth,
    style.borderLeftWidth,
  ].every((width) => parseFloat(width) > 0);

const meets = (a: DOMRect, b: DOMRect) =>
  b.width > 0 &&
  b.height > 0 &&
  a.left < b.right &&
  a.right > b.left &&
  a.top < b.bottom &&
  a.bottom > b.top;

/** For each box, whether nothing of the sheet lies under or over it. */
function freeBoxes(sheet: Element, layer: Element, boxes: DOMRect[]): boolean[] {
  const free = boxes.map(() => true);
  const range = document.createRange();
  const isMet = (rect: DOMRect) => boxes.some((box) => meets(box, rect));
  const take = (rect: DOMRect) =>
    boxes.forEach((box, i) => {
      if (meets(box, rect)) free[i] = false;
    });
  const walk = (element: Element) => {
    for (const node of element.childNodes) {
      if (node instanceof Text) {
        if (!node.data.trim()) continue;
        range.selectNodeContents(node);
        const lines = [...range.getClientRects()].filter(isMet);
        if (lines.length && getComputedStyle(element).visibility !== "hidden") lines.forEach(take);
        continue;
      }
      // The fold of the notebook is a part of the paper.
      if (!(node instanceof Element) || node === layer) continue;
      if (node.matches('[data-slot="spread-fold"]')) continue;
      const rect = node.getBoundingClientRect();
      // Only a screen reader gets what stands in a box of one pixel.
      if (Math.round(rect.width) === 1 && Math.round(rect.height) === 1) continue;
      const content = node.matches(CONTENT);
      if (isMet(rect)) {
        const style = getComputedStyle(node);
        if (style.visibility !== "hidden" && (content || isPanel(style))) take(rect);
      }
      if (!content) walk(node);
    }
  };
  walk(sheet);
  return free;
}

/** The doodles that have a free place on the sheet under the layer. */
function placeDoodles(layer: HTMLElement, place: Place, seed: number): Placed[] {
  const sheet = layer.offsetParent;
  const { clientWidth: width, clientHeight: height } = layer;
  // A hidden sheet has no size.
  if (!sheet || !width) return [];
  // The breakpoint `spread`: from it the sheet has a red margin on both sides.
  const wide = window.matchMedia("(width >= 56.25rem)").matches;
  // The breakpoint `sm`: from it the sheet of the entry has its strip.
  const strip = window.matchMedia("(width >= 40rem)").matches;
  const doodles: Placed[] = [];
  if (place === "margin" || place === "both") {
    for (const doodle of quiet(30, seed, wide ? 2 : 1))
      doodles.push({ ...doodle, place: "margin" });
  }
  if (place === "example" && strip) {
    for (const doodle of quiet(28, seed)) doodles.push({ ...doodle, place: "margin" });
  }
  if (place === "entry" && strip) {
    for (const doodle of compose(seed)) doodles.push({ ...doodle, place: "strip" });
  }
  if (place === "entry" && !strip) {
    // At the bottom right of a phone, which cuts off the left of the drawing.
    const foot = corner(seed, 2 * U);
    doodles.push({ ...foot, x: width - foot.width, y: height - foot.height, place: "corner" });
  }
  // The breakpoint `wide`: a narrower start page has no drawing at its top.
  if (place === "top" && window.matchMedia("(width >= 78rem)").matches) {
    const drawing = startPatch(seed);
    doodles.push({ ...drawing, x: width - drawing.width, place: "top" });
  }
  if (place === "corner" || place === "both") {
    // On the squares of the sheet, between its red lines.
    const foot = corner(seed);
    const x = Math.floor((width - (wide ? 49 : 0)) / U) * U - foot.width;
    const y = Math.floor(height / U) * U - foot.height;
    if (x >= (wide ? 49 : 25)) doodles.push({ ...foot, x, y, place: "corner" });
  }
  const fitting = doodles.filter((d) => d.y >= 0 && d.y + d.height <= height);
  const origin = layer.getBoundingClientRect();
  const free = freeBoxes(
    sheet,
    layer,
    fitting.map((d) => new DOMRect(origin.x + d.x, origin.y + d.y, d.width, d.height)),
  );
  return fitting.filter((_, i) => free[i]);
}

const placesOf = (doodles: Placed[]) => doodles.map((d) => `${d.x} ${d.y} ${d.width}`).join();

/**
 * The layer of the doodles of one screen, over the whole sheet: the nearest positioned box round it.
 * A doodle shows only where its place is free.
 */
function Doodles({ screen, place }: { screen: Screen; place: Place }) {
  const layerRef = useRef<HTMLDivElement>(null);
  const [doodles, setDoodles] = useState<Placed[]>([]);
  const [appearing, setAppearing] = useState(() => !shown.has(screen));

  useEffect(() => {
    const layer = layerRef.current!;
    const sheet = layer.offsetParent ?? layer.parentElement!;
    const seed = seedOf(screen);
    let frame = 0;
    const look = () => {
      frame = 0;
      const next = placeDoodles(layer, place, seed);
      if (next.length) shown.add(screen);
      setDoodles((old) => (placesOf(old) === placesOf(next) ? old : next));
    };
    const schedule = () => {
      frame ||= requestAnimationFrame(look);
    };
    // The layer has the size of the sheet; the content can also move inside an unchanged size.
    const sizes = new ResizeObserver(schedule);
    sizes.observe(layer);
    const content = new MutationObserver((records) => {
      if (records.some((record) => !layer.contains(record.target))) schedule();
    });
    content.observe(sheet, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
    });
    const events = ["load", "transitionend", "animationend"];
    for (const event of events) sheet.addEventListener(event, schedule, true);
    void document.fonts.ready.then(schedule);
    return () => {
      sizes.disconnect();
      content.disconnect();
      for (const event of events) sheet.removeEventListener(event, schedule, true);
      cancelAnimationFrame(frame);
      // A late `fonts.ready` asks for no frame.
      frame = -1;
    };
  }, [screen, place]);

  return (
    <div
      ref={layerRef}
      data-slot="doodles"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden text-primary select-none print:hidden"
    >
      {doodles.length > 0 && (
        <svg className="block size-full">
          {doodles.map((doodle) => (
            <g
              key={`${doodle.place} ${doodle.x} ${doodle.y}`}
              data-place={doodle.place}
              transform={`translate(${doodle.x} ${doodle.y})`}
            >
              <g
                className={cn(
                  OPACITY_CLASS[doodle.place],
                  // The start page comes in sooner than a working screen.
                  appearing && (doodle.place === "top" ? "animate-hatch" : "animate-doodle"),
                )}
                onAnimationEnd={() => setAppearing(false)}
                dangerouslySetInnerHTML={{ __html: doodle.art }}
              />
            </g>
          ))}
        </svg>
      )}
    </div>
  );
}

/** The squares of a sheet, hatched one after another while it waits. */
function Hatching() {
  const boxRef = useRef<HTMLDivElement>(null);
  // How far the box stands from the next lines of the squares of the sheet, and how many fit.
  const [fit, setFit] = useState({ x: 0, y: 0, columns: 0 });
  const [drawn, setDrawn] = useState(0);
  // The same objects from one square to the next, so a square that stands is not drawn again.
  const squares = useMemo(
    () =>
      hatching(seedOf("wait"), fit.columns).map(({ art, ...at }) => ({
        ...at,
        html: { __html: art },
      })),
    [fit.columns],
  );

  useEffect(() => {
    const box = boxRef.current!;
    const sheet = box.offsetParent ?? box.parentElement!;
    const look = () => {
      const from = sheet.getBoundingClientRect();
      const to = box.getBoundingClientRect();
      // A hidden sheet has no size.
      if (!to.width) return;
      const left = Math.round(to.left - from.left);
      const toLine = (at: number) => (U - (at % U)) % U;
      const x = toLine(left);
      const y = toLine(Math.round(to.top - from.top));
      // One square stays empty at the right, and a wide sheet takes 17.
      const columns = Math.max(0, Math.min(17, Math.floor((from.width - left - x) / U) - 1));
      setFit((old) =>
        old.x === x && old.y === y && old.columns === columns ? old : { x, y, columns },
      );
    };
    const sizes = new ResizeObserver(look);
    sizes.observe(sheet);
    sizes.observe(box);
    void document.fonts.ready.then(look);
    return () => sizes.disconnect();
  }, []);

  useEffect(() => {
    if (drawn >= squares.length) return;
    // With «less motion» all squares stand at once. The first row takes about 2 seconds.
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = setTimeout(
      () => setDrawn(still ? squares.length : drawn + 1),
      still ? 0 : squares[drawn]!.y ? 300 : 100,
    );
    return () => clearTimeout(timer);
  }, [drawn, squares]);

  return (
    <div
      ref={boxRef}
      data-slot="hatching"
      aria-hidden="true"
      // 14 rows of squares.
      className="pointer-events-none h-84 w-full text-primary select-none print:hidden"
    >
      <svg className="block size-full overflow-visible">
        <g transform={`translate(${fit.x} ${fit.y})`}>
          {squares.slice(0, drawn).map((square) => (
            <g key={`${square.x} ${square.y}`} transform={`translate(${square.x} ${square.y})`}>
              <g className="animate-hatch" dangerouslySetInnerHTML={square.html} />
            </g>
          ))}
        </g>
      </svg>
    </div>
  );
}

export { Doodles, Hatching };
