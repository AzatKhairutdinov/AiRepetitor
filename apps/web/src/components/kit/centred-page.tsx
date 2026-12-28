/** A screen on one sheet in the middle of the page: the logo, the product line and a card with the content. */
import type * as React from "react";
import { cn } from "@/lib/utils.ts";
import { Card, CardContent, CardHeader } from "../ui/card.tsx";
import { Text } from "../ui/text.tsx";
import { Logo } from "./logo.tsx";

const PRODUCT_LINE =
  "Загружайте свои материалы по языку — Репетитор сделает из них понятные конспекты и учебник";

function CentredPage({
  title,
  underMenu = false,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"main">, "title"> & {
  /** The heading of the card. A loading or an error answer leaves it out. */
  title?: React.ReactNode;
  /** The top menu is above the page: the page shows no second logo and fills no whole screen. */
  underMenu?: boolean;
}) {
  return (
    <main
      data-slot="centred-page"
      className={cn(
        "box-border flex flex-col items-center justify-center gap-6 p-6",
        !underMenu && "min-h-svh",
        className,
      )}
      {...props}
    >
      <div
        className={cn(
          "flex w-full max-w-sm flex-col gap-6",
          // Under the menu the sheet of the frame is there already.
          !underMenu && "sheet-grid box-content rounded-panel px-9 py-12",
        )}
      >
        <div className="flex flex-col items-center gap-1 text-center">
          {!underMenu && <Logo />}
          <Text variant="muted">{PRODUCT_LINE}</Text>
        </div>
        <Card className="gap-6 p-6">
          {title && (
            <CardHeader>
              <Text as="h1" variant="title">
                {title}
              </Text>
            </CardHeader>
          )}
          <CardContent className="flex flex-col gap-4">{children}</CardContent>
        </Card>
      </div>
    </main>
  );
}

export { CentredPage };
