/** The open notebook: two squared sheets with red margins and a fold; one sheet where the window is narrow. */
import { useLayoutEffect, useRef, useState } from "react";
import type * as React from "react";
import { cn } from "@/lib/utils.ts";

function Spread({
  fold = true,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  /** `false` for a text that runs in one column across the notebook. */
  fold?: boolean;
}) {
  return (
    <div
      data-slot="spread"
      className={cn(
        // A sheet with little on it keeps the size of a sheet: on a computer, the window under the menu.
        "sheet-grid relative box-border min-h-sheet min-w-0 rounded-panel pt-6 pb-12 text-card-foreground spread:min-h-open-sheet spread:pt-12 print:min-h-0 print:rounded-none print:p-0",
        className,
      )}
      {...props}
    >
      {fold && (
        <div
          data-slot="spread-fold"
          aria-hidden="true"
          className="absolute inset-y-0 left-1/2 hidden w-0.5 -translate-x-1/2 bg-cover/30 spread:block print:hidden"
        />
      )}
      {children}
    </div>
  );
}

// A half keeps to its side of the red margins and of the fold. A table too wide for its half takes
// the whole width, and the other half then stands under it.
const halfClass = "relative box-border grow basis-full pr-4 pl-10 print:p-0";
const leftHalfClass = "spread:basis-1/2 spread:pr-12 spread:pl-18 print:basis-[calc(50%-1rem)]";
const rightHalfClass = "spread:basis-1/2 spread:pr-18 spread:pl-12 print:basis-[calc(50%-1rem)]";

/**
 * The thin lines of a ruled row. They stand apart from its halves, at its top: the halves align by
 * their first lines of text, so one of them can start lower than the other. A narrow window has the
 * line over the left half only.
 */
function SpreadLines({ printsRight }: { printsRight: boolean }) {
  const lineClass = "border-0 border-t border-border";
  return (
    <div
      data-slot="spread-lines"
      aria-hidden="true"
      className="absolute inset-x-0 top-0 flex print:gap-x-8"
    >
      <div className={cn(halfClass, leftHalfClass)}>
        <div className={lineClass} />
      </div>
      <div
        className={cn(
          halfClass,
          rightHalfClass,
          "max-spread:hidden",
          !printsRight && "print:hidden",
        )}
      >
        <div className={lineClass} />
      </div>
    </div>
  );
}

/** One part of the page on both sheets: on a narrow window the right half stands under the left one. */
function SpreadRow({
  left,
  right,
  ruled = false,
  printsRight = true,
  className,
  ...props
}: React.ComponentProps<"div"> & {
  left: React.ReactNode;
  right?: React.ReactNode;
  /** A thin line over each half, e.g. between two rules of a topic. */
  ruled?: boolean;
  /** `false` when paper shows nothing of the right half, so the left one takes the width. */
  printsRight?: boolean;
}) {
  // The room of the line and under it.
  const roomClass = "pt-6.25";
  return (
    // The first lines of the two halves stand level.
    <div
      data-slot="spread-row"
      className={cn(
        "flex flex-wrap items-baseline gap-y-4 print:gap-x-8",
        ruled && "relative",
        className,
      )}
      {...props}
    >
      {ruled && <SpreadLines printsRight={printsRight} />}
      <div className={cn(halfClass, leftHalfClass)}>
        <div className={ruled ? roomClass : undefined}>{left}</div>
      </div>
      <div className={cn(halfClass, rightHalfClass, !printsRight && "print:hidden")}>
        <div className={ruled ? cn(roomClass, "max-spread:pt-0") : undefined}>{right}</div>
      </div>
    </div>
  );
}

/** A part of the page across both sheets. */
function SpreadFull({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="spread-full"
      className={cn("relative box-border pr-4 pl-10 spread:px-18 print:p-0", className)}
      {...props}
    />
  );
}

/**
 * How much of the top of the window the top menu and the `SpreadBar` stuck under it hide, in px.
 * A page with names of topics has such a bar.
 */
function coveredHeight(): number {
  const bar = document.querySelector<HTMLElement>('[data-slot="spread-bar"]');
  return bar ? parseFloat(getComputedStyle(bar).top) + bar.offsetHeight : 0;
}

/** The name of a topic on a yellow marker band: across both sheets, or one where the window is narrow. */
function SpreadTitle({
  fold = true,
  className,
  ...props
}: React.ComponentPropsWithoutRef<"div"> & {
  /** `false` under a `Spread` with no fold: the name keeps to the one column of its text. */
  fold?: boolean;
}) {
  // The band draws itself once, when the name comes into view (`stroke-title` in tokens.css). It is
  // whole until it is marked here, so a browser with no observer shows it. At the first look any part
  // in the window counts, so no name on screen waits. Later nearly the whole band must be there, so
  // the drawing is seen. The top menu and the bar hide a name, so the window starts under them. A
  // name that a jump only passes waits too (`jumpTo` marks the page).
  const ref = useRef<HTMLDivElement>(null);
  const [stroke, setStroke] = useState<"waiting" | "drawn">();
  const drawn = stroke === "drawn";

  useLayoutEffect(() => {
    if (drawn || !("IntersectionObserver" in window)) return;
    const title = ref.current!;
    setStroke("waiting");
    let first = true;
    let observer: IntersectionObserver | undefined;
    const read = (entries: IntersectionObserverEntry[]) => {
      const passing = "jump" in document.documentElement.dataset;
      const seen = entries.some((e) => (first ? e.isIntersecting : e.intersectionRatio >= 0.9));
      if (seen && !passing) setStroke("drawn");
      first = false;
    };
    // The observer says nothing when a jump ends, and it keeps the height of the cover that it
    // started with. So a new one looks after a jump and after a change of the window.
    const look = () => {
      observer?.disconnect();
      // With the page named as the root, the margin counts in a frame too, as in the tests.
      observer = new IntersectionObserver(read, {
        root: document,
        rootMargin: `-${coveredHeight()}px 0px 0px`,
        threshold: [0, 0.9],
      });
      observer.observe(title);
    };
    look();
    window.addEventListener("jumpend", look);
    window.addEventListener("resize", look);
    return () => {
      window.removeEventListener("jumpend", look);
      window.removeEventListener("resize", look);
      observer?.disconnect();
    };
  }, [drawn]);

  return (
    <div
      ref={ref}
      data-slot="spread-title"
      data-fold={fold}
      data-stroke={stroke}
      className={cn(
        "stroke-title mt-8 mb-4 box-border py-2 pr-4 pl-10 spread:px-18 print:m-0 print:break-after-avoid print:p-0",
        className,
      )}
      {...props}
    />
  );
}

/** A strip of paper that stays under the top menu while the sheets scroll, e.g. with the topic on screen. */
function SpreadBar({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="spread-bar"
      className={cn(
        "sticky top-cover z-20 box-border ml-6.25 bg-card py-2 pr-4 pl-3.75 spread:mx-12.25 spread:pl-5.75 print:hidden",
        className,
      )}
      {...props}
    />
  );
}

export { Spread, SpreadBar, SpreadFull, SpreadRow, SpreadTitle };
