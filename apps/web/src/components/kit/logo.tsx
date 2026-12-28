/** The sign of the product with its name, for the header and the screens before it. */
import type * as React from "react";
import { PRODUCT_NAME } from "@/lib/product.ts";
import { cn } from "@/lib/utils.ts";
import { Text } from "../ui/text.tsx";
import darkSign from "./logo-dark.svg";
import lightSign from "./logo-main.svg";

function Logo({
  tone = "default",
  className,
  ...props
}: React.ComponentProps<"span"> & {
  /** `cover` on the dark cover of the notebook. */
  tone?: "default" | "cover";
}) {
  return (
    <span data-slot="logo" className={cn("inline-flex items-center gap-2", className)} {...props}>
      {/* The name stands next to the sign, so a screen reader skips the picture. */}
      <img src={lightSign} alt="" className="size-8 shrink-0 dark:hidden" />
      <img src={darkSign} alt="" className="hidden size-8 shrink-0 dark:block" />
      <Text as="span" variant="subheading" className={cn(tone === "cover" && "text-on-cover")}>
        {PRODUCT_NAME}
      </Text>
    </span>
  );
}

export { Logo };
