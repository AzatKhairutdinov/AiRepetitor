/** The cover of the notebook round the screens: the top menu, which stays on scroll, then the paper. */
import type * as React from "react";
import { cn } from "@/lib/utils.ts";

// The menu and the screen line up on one width. On paper both lose their frame.
const widthClass =
  "mx-auto box-border w-full max-w-324 px-2 spread:px-6 print:max-w-none print:p-0";

function AppShell({
  menu,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  /** The top menu. */
  menu: React.ReactNode;
}) {
  return (
    <div data-slot="app-shell" className={cn("flex min-h-svh flex-col", className)} {...props}>
      <header className="sticky top-0 z-40 bg-cover text-on-cover print:hidden">
        <div className={cn(widthClass, "pt-2 md:pt-4")}>{menu}</div>
      </header>
      <div className={cn(widthClass, "flex flex-1 flex-col pb-2 spread:pb-6")}>
        {/* A screen with no spread of its own stands on one sheet. */}
        <div data-slot="page" className="sheet-page relative flex-1">
          {children}
        </div>
      </div>
    </div>
  );
}

export { AppShell };
