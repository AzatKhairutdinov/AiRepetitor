/** A button with a fixed look and size; it can also wrap a link. */
import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type * as React from "react";
import { cn } from "@/lib/utils.ts";
import { glassClass } from "../kit/glass.tsx";

const buttonVariants = cva(
  "inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-md border border-transparent text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        // The main action of a screen: a yellow stroke. A button that holds a choice, with
        // `aria-pressed`, stays blue. On a link too, e.g. «Добавить почту»: no underline, and the
        // height of a button.
        default:
          "box-border bg-primary text-primary-foreground no-underline hover:bg-primary/90 [&:not([aria-pressed])]:stroke-action",
        destructive: "bg-destructive text-destructive-foreground hover:bg-destructive/90",
        outline: "border-input bg-card text-foreground hover:bg-accent",
        secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        ghost: "bg-transparent text-foreground hover:bg-accent",
        // On a link too, e.g. «Открыть правило»: no underline, and the height of a button.
        tint: "box-border bg-primary/12 font-semibold text-primary no-underline hover:bg-primary/20",
        glass: cn(glassClass, "text-foreground hover:bg-accent"),
        link: "bg-transparent text-primary underline underline-offset-4 hover:no-underline",
        // Help on request, e.g. «Показать подсказку».
        marker: "bg-marker text-foreground hover:bg-marker/80",
        // A choice on a sheet, with its line only, e.g. a Topic of «Словарь».
        line: "border-ivory-line bg-transparent text-foreground hover:bg-primary/12",
        // The same for what still waits for its place, e.g. «Разобрать».
        dashed:
          "border-dashed border-marker-line bg-transparent text-foreground hover:bg-primary/12",
        // A quiet action inside a screen, e.g. «Уже знаю» of a word of «Тренажёр».
        plain: "bg-transparent text-primary hover:bg-primary/12",
        // An action that does not draw the eye until it is needed, e.g. «Здесь ошибка» at a rule.
        faint: "bg-transparent text-muted-foreground hover:bg-primary/12 hover:text-primary",
        // The action on a dark bar, e.g. «Отменить» in a message at the bottom.
        inverse:
          "bg-transparent font-semibold text-background underline underline-offset-4 hover:bg-background/15",
        // Words on the dark cover of the notebook, e.g. «Тёмная тема».
        cover:
          "bg-transparent text-on-cover underline underline-offset-4 hover:bg-cover-tab focus-visible:outline-action",
        // A link of the menu of the start page, on the cover: underlined under the pointer.
        menu: "bg-transparent text-on-cover no-underline underline-offset-4 hover:underline focus-visible:outline-action",
        // The name on the cover that opens its window.
        account:
          "bg-transparent text-on-cover underline-offset-4 hover:bg-cover-tab focus-visible:outline-action data-[active]:underline data-[state=open]:bg-cover-tab",
        // A full row of the window of the name; the page on the screen is filled.
        window:
          "box-border border-foreground bg-transparent text-foreground no-underline hover:bg-accent aria-[current]:bg-foreground aria-[current]:text-background",
        // A row of a drop list: the marker lies under the current one.
        row: "box-border justify-between bg-transparent text-foreground no-underline hover:bg-accent aria-[current]:font-bold aria-[current]:stroke-marker",
        // A heading or a word that opens a drop list.
        picker: "relative justify-start bg-transparent text-foreground hover:text-primary",
        // A tab inside a page: a wave lies under the pressed one.
        underline:
          "relative bg-transparent text-foreground hover:text-primary aria-pressed:font-bold",
        // One choice of a list with a tick, e.g. a language of the entry: the chosen one is framed.
        tick: "border-field-line bg-card text-foreground hover:bg-accent aria-pressed:border-foreground aria-pressed:bg-accent",
        // A field for files: a press opens the file choice, and files may be dragged onto it.
        drop: "border-2 border-dashed border-foreground bg-card text-foreground hover:bg-accent",
        // An answer that gets a drawn circle.
        circled: "relative bg-transparent text-foreground",
      },
      // Tailwind has no base reset here, so a button takes the font of the page by `[font:inherit]`.
      // It also wins over a text size and a weight, so a size with its own takes only the family.
      size: {
        default: "h-11 px-4 py-2 [font:inherit]",
        sm: "h-11 px-3 [font:inherit]",
        // A text link flush with the edge of what is round it, e.g. «Назад» of the entry.
        flush: "h-11 px-0 [font:inherit]",
        lg: "h-11 px-6 [font:inherit]",
        icon: "size-11 [font:inherit]",
        // A button of the top menu.
        bar: "h-11 px-2 text-sm [font-family:inherit] md:text-base",
        row: "h-auto min-h-11 w-full min-w-0 shrink items-baseline gap-4 rounded-sm px-4 py-2 text-left text-base font-normal whitespace-normal wrap-break-word [font-family:inherit]",
        picker:
          "h-auto min-h-12 max-w-full min-w-0 shrink gap-2 px-0 pb-2 text-left text-xl leading-7 font-bold whitespace-normal wrap-break-word [font-family:inherit]",
        title:
          "h-auto min-h-12 max-w-full min-w-0 shrink gap-3 px-0 pb-2 text-left text-4xl leading-12 font-extrabold whitespace-normal wrap-break-word [font-family:inherit] spread:text-5xl",
        underline: "h-auto min-h-12 px-0 pb-2 text-base [font-family:inherit] spread:text-lg",
        circled:
          "h-auto min-h-11 max-w-full min-w-0 shrink px-3 py-2 text-lg font-medium whitespace-normal wrap-break-word [font-family:inherit]",
        // A link of a menu that keeps the text of the page: a long one wraps.
        wrap: "h-auto min-h-11 max-w-full min-w-0 shrink px-3 py-2 text-center whitespace-normal wrap-anywhere [font:inherit]",
        // The main action of the start page, large: a long name wraps.
        start:
          "h-auto min-h-14 max-w-full min-w-0 shrink px-6 py-2 text-center text-lg leading-6 font-bold whitespace-normal wrap-anywhere [font-family:inherit] page:px-8 page:text-xl page:leading-6",
        // A short action under a line of text: its own small text, and a long one wraps.
        inline:
          "h-auto min-h-11 max-w-full min-w-0 shrink px-3 py-1 text-right font-normal whitespace-normal wrap-break-word [font-family:inherit]",
        // One choice of a list or of a grid: its name from the left, a long one wraps.
        option:
          "h-auto min-h-11 min-w-0 shrink justify-start rounded-2xl px-3 py-2 text-left whitespace-normal wrap-break-word [font:inherit]",
        // A choice with its tick at the end of the row.
        tick: "h-auto min-h-16 w-full min-w-0 shrink justify-between gap-4 px-4 py-2 text-left text-base font-semibold whitespace-normal wrap-break-word [font-family:inherit]",
        // The field for files: its lines one under another.
        drop: "h-auto min-h-44 w-full min-w-0 shrink flex-col gap-0 px-4 py-6 text-base font-normal whitespace-normal wrap-break-word [font-family:inherit]",
        // The action of a task or of its result.
        xl: "h-13 px-8 text-lg font-semibold [font-family:inherit]",
        // One of the answers of a task: a long one wraps.
        choice:
          "h-auto min-h-11 max-w-full min-w-0 shrink px-4 py-2 text-base font-semibold whitespace-normal wrap-break-word [font-family:inherit]",
        // A group of «Разложи по группам»: its name on top, then its words as lines.
        panel:
          "h-auto min-h-24 min-w-0 shrink flex-col items-stretch justify-start gap-1 rounded-2xl p-2 text-left text-base font-normal whitespace-normal wrap-break-word [font-family:inherit] md:p-4",
        // One letter of a word that the Learner builds.
        letter:
          "h-auto min-h-12 min-w-11 rounded-xl px-2 py-2 text-xl font-bold [font-family:inherit]",
        // The same letter in its cell of the answer: as large as the cell, with no least width or
        // height, and the letters of the cell.
        cell: "size-full min-w-0 shrink rounded-xl border-0 p-0 [font:inherit]",
        // A large choice with a number, a title, a text and a list, e.g. a time of «Тренажёр». They stay
        // together at the top, also when a neighbour in the row is taller.
        card: "grid h-full w-full min-w-0 shrink grid-cols-1 content-start items-start justify-stretch gap-2 rounded-panel px-6 pt-8 pb-6 text-left whitespace-normal wrap-break-word [font:inherit] md:px-8",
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
