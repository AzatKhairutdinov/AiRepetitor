/** Words of a place or a direction, each with a small drawing and a caption, and a text of it all. */
import { PICTURE_PLACES } from "@airepetitor/formats/pictures";
import type * as React from "react";
import { cn } from "@/lib/utils.ts";

type Place = keyof typeof PICTURE_PLACES;

/** The thing that the dot stands by. */
const thing = (x = 16) => (
  <rect
    x={x}
    y="14"
    width="16"
    height="14"
    strokeWidth="1.5"
    className="fill-card stroke-muted-foreground"
  />
);

const dot = (cx: number, cy: number) => <circle cx={cx} cy={cy} r="4" className="fill-primary" />;

const beside = (cx: number, cy: number) => (
  <>
    {thing()}
    {dot(cx, cy)}
  </>
);

/** The speaker at `x`, and an arrow from `from` to the right. */
const moving = (x: number, from: number) => (
  <>
    <path
      d={`M${x - 7} 34c0-13 14-13 14 0`}
      fill="none"
      strokeWidth="1.5"
      className="stroke-muted-foreground"
    />
    <circle cx={x} cy="16" r="4" className="fill-muted-foreground" />
    <path
      d={`M${from} 22h22m-6-6 6 6-6 6`}
      fill="none"
      strokeWidth="2.5"
      className="stroke-primary"
    />
  </>
);

const DRAWINGS: Record<Place, React.ReactNode> = {
  on: beside(24, 10),
  above: beside(24, 4),
  below: beside(24, 34),
  inside: beside(24, 21),
  left: beside(8, 21),
  right: beside(40, 21),
  near: beside(36, 11),
  far: (
    <>
      {thing(4)}
      {dot(43, 6)}
    </>
  ),
  between: (
    <>
      {thing(3)}
      {thing(29)}
      {dot(24, 21)}
    </>
  ),
  front: beside(24, 28),
  // Drawn first, so the thing hides a half of it.
  behind: (
    <>
      {dot(24, 14)}
      {thing()}
    </>
  ),
  opposite: (
    <>
      {thing(4)}
      <path d="M22 21h12" strokeDasharray="2 3" className="stroke-muted-foreground" />
      {dot(40, 21)}
    </>
  ),
  corner: (
    <>
      <path d="M10 6v28h30" fill="none" strokeWidth="1.5" className="stroke-muted-foreground" />
      {dot(15, 29)}
    </>
  ),
  towards: moving(39, 4),
  away: moving(9, 20),
};

/**
 * `stack`: a large drawing over its words. `row`: a small drawing at the left of its words, in as
 * many columns as the picture has room for.
 */
const LAYOUT_CLASSES = {
  stack: {
    root: "",
    list: "grid-cols-2 sm:grid-cols-3",
    mark: "text-center",
    drawing: "mx-auto block h-20 w-24",
  },
  row: {
    root: "@container",
    list: "grid-cols-1 @xs:grid-cols-2 @2xl:grid-cols-4",
    mark: "flex items-center gap-2",
    drawing: "h-10 w-12 shrink-0",
  },
};

function Picture({
  marks,
  layout = "stack",
}: {
  marks: readonly {
    place: Place;
    form: string;
    caption: string;
    /** The words as the screen writes them, when they can be pressed. */
    shown?: { form: React.ReactNode; caption: React.ReactNode };
  }[];
  layout?: keyof typeof LAYOUT_CLASSES;
}) {
  // Words that can be pressed stay in reach of a screen reader, which then reads them in place.
  const pressable = marks.some((m) => m.shown);
  return (
    <figure data-slot="picture" className={cn("m-0 my-2", LAYOUT_CLASSES[layout].root)}>
      {/* The description for a screen reader, which does not see the drawings. */}
      <figcaption className="sr-only">
        Схема.
        {!pressable &&
          ` ${marks.map((m) => `${m.form} — ${m.caption}: ${PICTURE_PLACES[m.place]}`).join("; ")}.`}
      </figcaption>
      <div
        aria-hidden={pressable ? undefined : true}
        className={cn("grid gap-2", LAYOUT_CLASSES[layout].list)}
      >
        {marks.map((m, i) => (
          <div
            key={i}
            className={cn(
              "rounded-lg border border-border bg-card p-2 wrap-anywhere print:break-inside-avoid",
              LAYOUT_CLASSES[layout].mark,
            )}
          >
            <svg viewBox="0 0 48 40" aria-hidden="true" className={LAYOUT_CLASSES[layout].drawing}>
              {DRAWINGS[m.place]}
            </svg>
            <span className="block">
              <span className="block font-bold">{m.shown?.form ?? m.form}</span>
              <span className="block text-sm text-muted-foreground">
                {m.shown?.caption ?? m.caption}
              </span>
              {pressable && <span className="sr-only">{PICTURE_PLACES[m.place]}</span>}
            </span>
          </div>
        ))}
      </div>
    </figure>
  );
}

export { Picture };
