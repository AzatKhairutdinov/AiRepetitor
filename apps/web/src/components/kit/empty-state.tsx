/** A message for a list or a page with nothing in it, with an optional action that fills it. */
import type * as React from "react";
import { cn } from "@/lib/utils.ts";
import { Text } from "../ui/text.tsx";

function EmptyState({
  title,
  description,
  action,
  className,
  ...props
}: Omit<React.ComponentProps<"div">, "title"> & {
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div
      data-slot="empty-state"
      className={cn(
        "flex flex-col items-center gap-2 rounded-panel border border-dashed border-border p-8 text-center",
        className,
      )}
      {...props}
    >
      <Text as="h2" variant="subheading">
        {title}
      </Text>
      {description && <Text variant="muted">{description}</Text>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export { EmptyState };
