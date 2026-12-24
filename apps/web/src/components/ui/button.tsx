/** A button with a fixed look and size; it can also wrap a link. */
import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type * as React from "react";
import { cn } from "@/lib/utils.ts";
import { glassClass } from "../kit/glass.tsx";

const buttonVariants = cva(
  "inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full border border-transparent text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/90",
        destructive: "bg-destructive text-destructive-foreground hover:bg-destructive/90",
        outline: "border-input bg-card text-foreground hover:bg-accent",
        secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        ghost: "bg-transparent text-foreground hover:bg-accent",
        // On a link too, e.g. «Открыть правило»: no underline, and the height of a button.
        tint: "box-border bg-primary/12 font-semibold text-primary no-underline hover:bg-primary/20",
        glass: cn(glassClass, "text-foreground hover:bg-glass-strong"),
        link: "bg-transparent text-primary underline underline-offset-4 hover:no-underline",
        // Help on request, e.g. «Показать подсказку».
        marker: "bg-marker text-foreground hover:bg-marker/80",
        // A choice on an ivory sheet, with its line only, e.g. a Topic of «Словарь».
        line: "border-ivory-line bg-transparent text-foreground hover:bg-primary/12",
        // The same for what still waits for its place, e.g. «Разобрать».
        dashed:
          "border-dashed border-marker-line bg-transparent text-foreground hover:bg-primary/12",
        // A quiet action inside a list, e.g. the Topic of a word of «Словарь».
        plain: "bg-transparent text-primary hover:bg-primary/12",
        // The action on a dark bar, e.g. «Отменить» in a message at the bottom.
        inverse:
          "bg-transparent font-semibold text-background underline underline-offset-4 hover:bg-background/15",
      },
      // Tailwind has no base reset here, so a button takes the font of the page by `[font:inherit]`.
      // It also wins over a text size and a weight, so a size with its own takes only the family.
      size: {
        default: "h-10 px-4 py-2 [font:inherit]",
        sm: "h-8 px-3 [font:inherit]",
        lg: "h-11 px-6 [font:inherit]",
        icon: "size-10 [font:inherit]",
        // A choice with a name of any length: a long one wraps instead of pushing the page wide. On a
        // phone it keeps one line, for a row that scrolls.
        tag: "h-auto min-h-10 max-w-full shrink px-4 py-2 whitespace-normal wrap-break-word [font:inherit] max-sm:max-w-none max-sm:shrink-0 max-sm:whitespace-nowrap",
        // A short action under a line of text: its own small text, and a long one wraps.
        inline:
          "h-auto min-h-9 max-w-full min-w-0 shrink px-2.5 py-1 text-right font-normal whitespace-normal wrap-break-word [font-family:inherit]",
        // One choice of a list in a grid: its name from the left, a long one wraps.
        option:
          "h-auto min-h-11 min-w-0 shrink justify-start rounded-2xl px-3.5 py-2 text-left whitespace-normal wrap-break-word [font:inherit]",
        // The action of a task or of its result.
        xl: "h-13 px-8 text-lg font-semibold [font-family:inherit]",
        // One of the answers of a task: a long one wraps.
        choice:
          "h-auto min-h-11 max-w-full min-w-0 shrink px-5 py-2 text-base font-semibold whitespace-normal wrap-break-word [font-family:inherit]",
        // One of the pictures of a task: the colour of the button stands around it.
        picture: "h-auto w-full min-w-0 shrink rounded-2xl p-1.5",
        // A group of «Разложи по группам»: its name on top, then its words as lines.
        panel:
          "h-auto min-h-24 min-w-0 shrink flex-col items-stretch justify-start gap-1 rounded-2xl px-3 py-3 text-left text-base font-normal whitespace-normal wrap-break-word [font-family:inherit] md:px-4",
        // One letter of a word that the Learner builds.
        letter:
          "h-auto min-h-12 min-w-11 rounded-xl px-2 py-2 text-xl font-bold [font-family:inherit]",
        // A large choice with a number, a title, a text and a list, e.g. a time of «Тренажёр». In a grid
        // with `row-span-4 grid-rows-subgrid` around it, the four stand level with those of its neighbours.
        card: "row-span-4 grid h-full w-full min-w-0 shrink grid-cols-1 grid-rows-subgrid items-start justify-stretch gap-3 rounded-panel px-6 pt-8 pb-6 text-left whitespace-normal wrap-break-word [font:inherit] md:px-8",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot.Root : "button";
  return (
    <Comp
      data-slot="button"
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}

export { Button, buttonVariants };
