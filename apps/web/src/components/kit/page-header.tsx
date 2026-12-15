/** The top of a screen: a title, an optional description and the actions of the screen. */
import type * as React from "react";
import { cn } from "@/lib/utils.ts";
import { Text } from "../ui/text.tsx";

function PageHeader({
  title,
  description,
  actions,
  className,
  ...props
}: Omit<React.ComponentProps<"header">, "title"> & {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <header
      data-slot="page-header"
      className={cn("flex flex-wrap items-start justify-between gap-4", className)}
      {...props}
    >
      <div className="flex flex-col gap-1">
        <Text as="h1" variant="title">
          {title}
        </Text>
        {description && <Text variant="muted">{description}</Text>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </header>
  );
}

export { PageHeader };
