/** The template of a list screen: a header, then an optional toolbar, then the list. */
import type * as React from "react";
import { cn } from "@/lib/utils.ts";
import { PageHeader } from "./page-header.tsx";

function ListPage({
  title,
  description,
  actions,
  toolbar,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"main">, "title"> & {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  /** Filters or a search field above the list. */
  toolbar?: React.ReactNode;
}) {
  return (
    <main data-slot="list-page" className={cn("flex flex-col gap-4", className)} {...props}>
      <PageHeader title={title} description={description} actions={actions} />
      {toolbar && <div className="flex flex-wrap items-center gap-2">{toolbar}</div>}
      {children}
    </main>
  );
}

export { ListPage };
