/** The frame of the screens with a language: the top menu, which stays on scroll, then the screen. */
import type * as React from "react";
import { cn } from "@/lib/utils.ts";
import { Glass } from "./glass.tsx";

// The menu and the screen line up on one width. On paper both lose their frame.
const widthClass =
  "mx-auto box-border w-full max-w-360 px-3 md:px-6 xl:px-18 print:max-w-none print:p-0";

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
      <header className={cn(widthClass, "sticky top-0 z-40 pt-3 md:pt-6 print:hidden")}>
        <div className="relative box-border flex min-h-16 items-center rounded-panel px-2 py-2 md:rounded-full md:pr-3 md:pl-5">
          {/* The glass lies behind the row, not around it: a list of the menu can blur the page only outside a blurred box. */}
          <Glass aria-hidden="true" className="absolute inset-0 md:rounded-full" />
          <div className="relative w-full">{menu}</div>
        </div>
      </header>
      <div className={cn(widthClass, "flex-1 px-6 py-6")}>{children}</div>
    </div>
  );
}

export { AppShell };
