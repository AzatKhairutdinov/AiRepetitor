/** A row of menu items; an item is a link or opens a small list of links under it. */
import { cva, type VariantProps } from "class-variance-authority";
import { NavigationMenu as NavigationMenuPrimitive } from "radix-ui";
import type * as React from "react";
import { cn } from "@/lib/utils.ts";

const chevron = (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    className="size-4 shrink-0 opacity-60"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="m6 9 6 6 6-6" />
  </svg>
);

const itemClass =
  "inline-flex h-9 items-center justify-center gap-1 rounded-full px-3 text-sm font-medium text-foreground no-underline transition-colors [font:inherit] hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

// A larger item of a bar on glass. The selected one is see-through blue; its blue text needs the stronger glass behind it.
const barClass =
  "h-10 gap-1.5 px-2.5 text-sm font-semibold hover:bg-glass-strong lg:px-4.5 lg:text-base data-[active]:bg-primary/12 data-[active]:text-primary";

/** Where the list opens: under the left or the right edge of its item. */
const contentVariants = cva(
  "absolute top-full z-50 mt-1.5 w-max min-w-44 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-md",
  { variants: { align: { start: "left-0", end: "right-0" } }, defaultVariants: { align: "start" } },
);

const linkVariants = cva(cn(itemClass, "justify-start data-[active]:bg-accent"), {
  variants: {
    variant: {
      default: "",
      bar: barClass,
      // Two lines of a list: a name and a note under it.
      row: "box-border h-auto w-full flex-col items-start gap-0.5 rounded-xl px-3 py-2 hover:bg-glass-strong data-[active]:bg-primary/12",
      // One line of a list: a name, and a short note at the right edge.
      split:
        "box-border h-auto w-full items-baseline justify-between gap-4 rounded-xl px-3 py-2 hover:bg-glass-strong data-[active]:bg-primary/12",
      // The one action of a list, as a filled button.
      action:
        "box-border h-11 w-full cursor-pointer justify-center border-0 bg-primary px-4 font-semibold text-primary-foreground hover:bg-primary/90",
    },
  },
  defaultVariants: { variant: "default" },
});

function NavigationMenu({
  className,
  children,
  ...props
}: React.ComponentProps<typeof NavigationMenuPrimitive.Root>) {
  return (
    <NavigationMenuPrimitive.Root
      data-slot="navigation-menu"
      className={cn("relative flex max-w-max flex-1 items-center", className)}
      {...props}
    >
      {children}
    </NavigationMenuPrimitive.Root>
  );
}

function NavigationMenuList({
  className,
  ...props
}: React.ComponentProps<typeof NavigationMenuPrimitive.List>) {
  return (
    <NavigationMenuPrimitive.List
      data-slot="navigation-menu-list"
      className={cn("m-0 flex list-none items-center gap-1 p-0", className)}
      {...props}
    />
  );
}

function NavigationMenuItem({
  className,
  ...props
}: React.ComponentProps<typeof NavigationMenuPrimitive.Item>) {
  return (
    <NavigationMenuPrimitive.Item
      data-slot="navigation-menu-item"
      className={cn("relative", className)}
      {...props}
    />
  );
}

function NavigationMenuTrigger({
  className,
  variant,
  children,
  onClick,
  ...props
}: React.ComponentProps<typeof NavigationMenuPrimitive.Trigger> & { variant?: "default" | "bar" }) {
  return (
    <NavigationMenuPrimitive.Trigger
      data-slot="navigation-menu-trigger"
      className={cn(
        itemClass,
        "cursor-pointer border-0 bg-transparent",
        variant === "bar" && barClass,
        className,
      )}
      onClick={(event) => {
        onClick?.(event);
        // A mouse opens the list by hover before it can click: that click must not close it again.
        const mouse = (event.nativeEvent as PointerEvent).pointerType === "mouse";
        if (mouse && event.currentTarget.dataset["state"] === "open") event.preventDefault();
      }}
      {...props}
    >
      {children}
      {chevron}
    </NavigationMenuPrimitive.Trigger>
  );
}

function NavigationMenuContent({
  className,
  align,
  ...props
}: React.ComponentProps<typeof NavigationMenuPrimitive.Content> &
  VariantProps<typeof contentVariants>) {
  return (
    <NavigationMenuPrimitive.Content
      data-slot="navigation-menu-content"
      className={cn(contentVariants({ align }), className)}
      {...props}
    />
  );
}

function NavigationMenuLink({
  className,
  variant,
  ...props
}: React.ComponentProps<typeof NavigationMenuPrimitive.Link> & VariantProps<typeof linkVariants>) {
  return (
    <NavigationMenuPrimitive.Link
      data-slot="navigation-menu-link"
      className={cn(linkVariants({ variant }), className)}
      {...props}
    />
  );
}

export {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
  NavigationMenuTrigger,
};
