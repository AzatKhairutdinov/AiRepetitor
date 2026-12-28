/** A bar cut into parts by their shares, with a label under the start of each part. */
import { useLayoutEffect, useRef, useState } from "react";
import type * as React from "react";
import { cn } from "@/lib/utils.ts";

interface Part {
  key: string;
  /** How much of the bar the part takes, against the sum of all shares. */
  share: number;
  label: React.ReactNode;
  /** The colour of the part; the tone `one` draws every part alike. */
  className?: string;
}

/**
 * On a phone, and when a part is too narrow for its label, the labels stand one under another, so no
 * word is cut.
 */
function ShareBar({
  parts,
  tone = "parts",
  className,
}: {
  parts: Part[];
  /** `one`: every part in the same colour, with a gap between two. */
  tone?: "parts" | "one";
  className?: string;
}) {
  const list = useRef<HTMLUListElement>(null);
  const [narrow, setNarrow] = useState(false);
  const columns = { gridTemplateColumns: parts.map((p) => `minmax(0, ${p.share}fr)`).join(" ") };

  useLayoutEffect(() => {
    const box = list.current!;
    const labels = [...box.querySelectorAll("span[data-label]")] as HTMLElement[];
    const total = parts.reduce((sum, p) => sum + p.share, 0);
    // The width of a label and of the list are the same in a row and one under another.
    const measure = () =>
      setNarrow(parts.some((p, i) => labels[i]!.offsetWidth > (box.clientWidth * p.share) / total));
    measure();
    // A label also changes its width when the font arrives.
    const observer = new ResizeObserver(measure);
    for (const element of [box, ...labels]) observer.observe(element);
    return () => observer.disconnect();
  }, [parts]);

  return (
    <div data-slot="share-bar" className={cn("flex flex-col gap-3", className)}>
      <div
        aria-hidden="true"
        className={cn("grid h-4.5 overflow-hidden rounded-sm", tone === "one" && "gap-0.5")}
        style={columns}
      >
        {parts.map((p) => (
          <div key={p.key} className={tone === "one" ? "bg-primary" : p.className} />
        ))}
      </div>
      <ul
        ref={list}
        className={cn("m-0 flex list-none flex-col gap-y-1 p-0", !narrow && "sm:grid")}
        style={columns}
      >
        {parts.map((p) => (
          <li key={p.key} className="min-w-0">
            <span data-label className="inline-block pr-3 whitespace-nowrap">
              {p.label}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export { ShareBar };
