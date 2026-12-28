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
  "inline-flex min-h-11 items-center justify-center gap-1 rounded-md px-3 text-sm font-medium text-foreground no-underline transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

/** Where the list opens: under the left or the right edge of its item. */
const contentVariants = cva(
  "absolute top-full z-50 mt-2 w-max min-w-44 rounded-lg border-2 border-primary bg-popover p-2 text-popover-foreground",
  { variants: { align: { start: "left-0", end: "right-0" } }, defaultVariants: { align: "start" } },
);

const linkVariants = cva(itemClass, {
  variants: {
    variant: {
      // A row of a list: the marker lies under the current one.
      default:
        "justify-start rounded-sm [font:inherit] data-[active]:font-bold data-[active]:stroke-marker",
      // A tab on the cover of the notebook: the current one is paper.
      tab: "h-12 min-w-0 flex-1 flex-col gap-0 rounded-none rounded-t-lg bg-cover-tab px-1 text-center leading-5 text-on-cover underline-offset-4 [font-family:inherit] hover:bg-cover-tab hover:underline focus-visible:outline-action data-[active]:bg-card data-[active]:font-bold data-[active]:text-foreground data-[active]:focus-visible:outline-ring md:flex-none md:px-3 md:text-base lg:px-6",
    },
  },
  defaultVariants: { variant: "default" },
});

const triggerVariants = cva(cn(itemClass, "cursor-pointer border-0 bg-transparent"), {
  variants: {
    variant: {
      default: "[font:inherit]",
      // On the dark cover of the notebook.
      cover:
        "gap-2 px-2 text-on-cover underline-offset-4 [font-family:inherit] hover:bg-cover-tab focus-visible:outline-action data-[active]:underline md:text-base",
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
}: React.ComponentProps<typeof NavigationMenuPrimitive.Trigger> &
  VariantProps<typeof triggerVariants>) {
  return (
    <NavigationMenuPrimitive.Trigger
      data-slot="navigation-menu-trigger"
      className={cn(triggerVariants({ variant }), className)}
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
