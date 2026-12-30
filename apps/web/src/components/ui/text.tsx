/** Text with one of the fixed looks, as a paragraph, a span or a heading. */
import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";
import { cn } from "@/lib/utils.ts";

const textVariants = cva("m-0", {
  variants: {
    variant: {
      body: "text-base text-foreground",
      small: "text-sm text-foreground",
      muted: "text-sm text-muted-foreground",
      // A short line under a field that stays on one line on a phone.
      caption: "text-xs text-muted-foreground",
      title: "text-2xl font-bold tracking-tight text-foreground",
      heading: "text-xl font-bold tracking-tight text-foreground",
      subheading: "text-lg font-bold tracking-tight text-foreground",
      // A number that leads its card, e.g. the minutes of a time of «Тренажёр».
      display: "text-6xl leading-none font-bold tracking-tight text-foreground",
      // The large title of a screen, smaller on a phone.
      hero: "text-3xl font-bold tracking-tight text-foreground md:text-5xl",
      // What the Learner answers to.
      question: "text-3xl leading-tight font-bold tracking-tight text-foreground",
      // The title of a sheet that is a whole screen, smaller on a phone: the look of the button
      // size `title`. Paper keeps a smaller one.
      sheetTitle:
        "text-4xl leading-12 font-extrabold text-foreground spread:text-5xl print:text-3xl print:leading-10 print:font-bold print:tracking-tight",
      // The title of the entry sheet and the line under it.
      entry: "text-4xl leading-10 font-extrabold tracking-tight text-foreground",
      entrySub: "text-base text-muted-foreground",
      // The same on the squared entry sheet: their lines are a whole number of 24 px squares.
      entryRuled: "text-4xl leading-12 font-extrabold tracking-tight text-foreground",
      entrySubRuled: "text-base leading-6 text-muted-foreground",
      ruled: "text-base leading-6 wrap-break-word text-foreground",
      ruledMuted: "text-base leading-6 wrap-break-word text-muted-foreground",
      // The lines under a large title.
      lead: "text-xl text-muted-foreground",
      // The start page, on squared paper: each line is a whole number of 24 px squares.
      start: "text-lg leading-6 wrap-break-word text-foreground",
      startLead: "text-xl leading-6 wrap-break-word text-foreground",
      startTitle:
        "text-4xl leading-10 font-extrabold tracking-tight text-balance wrap-break-word text-foreground page:text-5xl page:leading-14",
      startHeading:
        "text-[1.75rem] leading-9 font-extrabold tracking-tight wrap-break-word text-foreground page:text-4xl page:leading-12",
      startSubheading: "text-xl leading-6 font-bold wrap-break-word text-foreground",
      // The name of a topic in a drawn lesson.
      startTopic: "text-2xl leading-8 font-bold wrap-break-word text-foreground",
      // The number of a step.
      startNumber: "text-5xl leading-12 font-extrabold text-primary",
      // A result of the start page, e.g. the time a tutor saves.
      startSum:
        "text-4xl leading-12 font-extrabold tracking-tight text-foreground page:text-5xl page:leading-14",
    },
  },
  defaultVariants: { variant: "body" },
});

/** Text with one of the fixed looks. `as` picks the tag, so a heading keeps its level. */
function Text({
  as: Tag = "p",
  variant,
  className,
  ...props
}: React.ComponentProps<"p"> &
  VariantProps<typeof textVariants> & {
    as?: "p" | "span" | "div" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
  }) {
  return <Tag data-slot="text" className={cn(textVariants({ variant }), className)} {...props} />;
}

export { Text, textVariants };
