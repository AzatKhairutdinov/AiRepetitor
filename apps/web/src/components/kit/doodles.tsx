/** Quiet pen doodles of the day on a sheet: in its margin and in its empty bottom corner. */
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils.ts";
import { corner, type Doodle, quiet, today, U } from "./doodle-art.ts";

// The number of a screen goes into the seed, so two screens differ on one day.
const SCREENS = {
  lesson: 1,
  textbook: 2,
  dictionary: 3,
  break: 4,
  result: 5,
  homework: 6,
  trainer: 7,
} as const;

type Screen = keyof typeof SCREENS;
type Place = "margin" | "corner" | "both";
type Placed = Doodle & { place: "margin" | "corner" };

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
  const doodles: Placed[] = [];
  if (place !== "corner") {
    for (const doodle of quiet(30, seed, wide ? 2 : 1))
      doodles.push({ ...doodle, place: "margin" });
  }
  if (place !== "margin") {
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
    const seed = Math.abs(today()) * 61 + SCREENS[screen];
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
                  doodle.place === "margin" ? "opacity-62" : "opacity-75",
                  appearing && "animate-doodle",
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

export { Doodles };
