/** The top of a screen: a title, an optional description and the actions of the screen. */
import type * as React from "react";
import { cn } from "@/lib/utils.ts";
import { Text } from "../ui/text.tsx";

function PageHeader({
  title,
  description,
  actions,
  size = "default",
  className,
  ...props
}: Omit<React.ComponentProps<"header">, "title"> & {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  /** `large` for a screen whose title asks the reader something. */
  size?: "default" | "large";
}) {
  const large = size === "large";
  return (
    <header
      data-slot="page-header"
      className={cn("flex flex-wrap items-start justify-between gap-4", className)}
      {...props}
    >
      <div className={cn("flex flex-col", large ? "gap-2" : "gap-1")}>
        <Text as="h1" variant={large ? "hero" : "title"}>
          {title}
        </Text>
        {description && <Text variant={large ? "lead" : "muted"}>{description}</Text>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </header>
  );
}

export { PageHeader };
