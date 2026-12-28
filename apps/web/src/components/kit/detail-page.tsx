/** The template of a detail screen: a header with the state of the thing, the sections and an optional side column. */
import type * as React from "react";
import { cn } from "@/lib/utils.ts";
import { PageHeader } from "./page-header.tsx";

function DetailPage({
  title,
  titleSize,
  description,
  actions,
  status,
  aside,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"main">, "title"> & {
  title: React.ReactNode;
  /** The look of the title, as `size` of `PageHeader`. */
  titleSize?: React.ComponentProps<typeof PageHeader>["size"];
  description?: React.ReactNode;
  actions?: React.ReactNode;
  /** The state of the thing, for example a status badge, shown above the sections. */
  status?: React.ReactNode;
  /** A column beside the sections, for example the related items. */
  aside?: React.ReactNode;
}) {
  return (
    <main data-slot="detail-page" className={cn("flex flex-col gap-4", className)} {...props}>
      <PageHeader
        title={title}
        size={titleSize}
        description={description}
        actions={actions}
      />
      {status && <div className="flex flex-wrap items-center gap-2">{status}</div>}
      <div className={cn("grid gap-6", aside && "md:grid-cols-[minmax(0,1fr)_20rem]")}>
        <div className="flex flex-col gap-6">{children}</div>
        {aside && <aside className="flex flex-col gap-4">{aside}</aside>}
      </div>
    </main>
  );
}

export { DetailPage };
