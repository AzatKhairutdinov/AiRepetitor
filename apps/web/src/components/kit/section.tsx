/** A titled block of a screen, with an optional description under the title. */
import type * as React from "react";
import { cn } from "@/lib/utils.ts";
import { Text } from "../ui/text.tsx";

function Section({
  title,
  description,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"section">, "title"> & {
  title: React.ReactNode;
  description?: React.ReactNode;
}) {
  return (
    <section data-slot="section" className={cn("flex flex-col gap-3", className)} {...props}>
      <div className="flex flex-col gap-1">
        <Text as="h2" variant="heading">
          {title}
        </Text>
        {description && <Text variant="muted">{description}</Text>}
      </div>
      {children}
    </section>
  );
}

export { Section };
