/** Questions with their answers, each closed until it is opened; they open without scripts too. */
import type * as React from "react";
import { Text } from "../ui/text.tsx";

function Questions({
  items,
  ...props
}: React.ComponentProps<"div"> & {
  items: readonly { question: string; answer: string }[];
}) {
  return (
    <div data-slot="questions" {...props}>
      {items.map(({ question, answer }) => (
        <details key={question} className="group border-b border-border">
          <summary className="box-border flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-2 font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
            <span className="min-w-0">{question}</span>
            {/* The sign only draws the state, which a screen reader hears from the element. */}
            <span aria-hidden="true" className="text-3xl text-primary group-open:hidden">
              +
            </span>
            <span aria-hidden="true" className="hidden text-3xl text-primary group-open:inline">
              –
            </span>
          </summary>
          <Text variant="start" className="max-w-180 pb-6">
            {answer}
          </Text>
        </details>
      ))}
    </div>
  );
}

export { Questions };
