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
  /**
   * `large` for a screen whose title asks the reader something; `sheet` for the large title that the
   * screens of the Learner share, e.g. «Мои данные».
   */
  size?: "default" | "large" | "sheet";
}) {
  const large = size === "large";
  return (
    <header
      data-slot="page-header"
      className={cn("flex flex-wrap items-start justify-between gap-4", className)}
      {...props}
    >
      <div className="flex flex-col gap-2">
        <Text
          as="h1"
          variant={large ? "hero" : size === "sheet" ? "sheetTitle" : "title"}
          // Paper keeps the size of `default`.
          className={size === "sheet" ? "print:text-2xl print:leading-8" : undefined}
        >
          {title}
        </Text>
        {description && <Text variant={large ? "lead" : "muted"}>{description}</Text>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </header>
  );
}

export { PageHeader };
