/** An answer that a hand draws a circle round: pale under the pointer, blue when chosen, red when wrong. */
import type * as React from "react";
import { cn } from "@/lib/utils.ts";
import { Button } from "../ui/button.tsx";

const OVAL_CLASSES = {
  none: "opacity-0 group-hover/circled:opacity-55 group-aria-pressed/circled:opacity-100",
  right: "opacity-100",
  wrong: "text-destructive opacity-100",
};

// The box of the oval: round a text it reaches far to the sides, round a picture a little on each
// side, into the gap between two pictures. It takes no room.
const BOX_CLASSES = {
  text: "top-px -left-3.5 h-[calc(100%-2px)] w-[calc(100%+28px)]",
  picture: "-top-1 -left-1 h-[calc(100%+8px)] w-[calc(100%+8px)]",
};

function CircledButton({
  mark = "none",
  picture = false,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<typeof Button>, "variant" | "size" | "asChild"> & {
  /** The verdict on the answer. With none, `aria-pressed` shows the choice. */
  mark?: keyof typeof OVAL_CLASSES;
  /** The answer is a picture, drawn by the child: no text, and no line through a wrong one. */
  picture?: boolean;
}) {
  return (
    <Button
      variant="circled"
      size={picture ? "picture" : "circled"}
      data-mark={mark}
      className={cn("group/circled", className)}
      {...props}
    >
      {picture ? (
        children
      ) : (
        <span
          className={cn(
            "min-w-0 wrap-break-word",
            mark === "wrong" && "text-destructive line-through decoration-2",
          )}
        >
          {children}
        </span>
      )}
      <svg
        aria-hidden="true"
        viewBox="0 0 100 40"
        preserveAspectRatio="none"
        className={cn(
          "pointer-events-none absolute animate-draw overflow-visible text-primary transition-opacity",
          BOX_CLASSES[picture ? "picture" : "text"],
          OVAL_CLASSES[mark],
        )}
      >
        <path
          d="M9 9C28 1 78 1 93 11C104 23 82 37 48 37C14 38-1 29 4 17C8 8 34 3 64 5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </Button>
  );
}

export { CircledButton };
