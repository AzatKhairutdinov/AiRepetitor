/** Words of a place or a direction, each with a small drawing and a caption, and a text of it all. */
import { PICTURE_PLACES } from "@airepetitor/formats/pictures";
import type * as React from "react";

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

function Picture({ marks }: { marks: readonly { place: Place; form: string; caption: string }[] }) {
  return (
    <figure data-slot="picture" className="m-0 my-2">
      {/* The description for a screen reader, which does not see the drawings. */}
      <figcaption className="sr-only">
        Схема. {marks.map((m) => `${m.form} — ${m.caption}: ${PICTURE_PLACES[m.place]}`).join("; ")}
        .
      </figcaption>
      <div aria-hidden="true" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {marks.map((m, i) => (
          <div
            key={i}
            className="rounded-lg border border-border bg-card p-2 text-center wrap-anywhere print:break-inside-avoid"
          >
            <svg viewBox="0 0 48 40" className="mx-auto block h-20 w-24">
              {DRAWINGS[m.place]}
            </svg>
            <span className="block font-bold">{m.form}</span>
            <span className="block text-sm text-muted-foreground">{m.caption}</span>
          </div>
        ))}
      </div>
    </figure>
  );
}

export { Picture };
