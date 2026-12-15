/** A screen in the middle of the page: the product name and its line above a card with the content. */
import type * as React from "react";
import { PRODUCT_NAME } from "@/lib/product.ts";
import { cn } from "@/lib/utils.ts";
import { Card, CardContent, CardHeader } from "../ui/card.tsx";
import { Text } from "../ui/text.tsx";

const PRODUCT_LINE =
  "Загружайте свои материалы по языку — Репетитор сделает из них понятные конспекты и учебник";

function CentredPage({
  title,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"main">, "title"> & {
  /** The heading of the card. A loading or an error answer leaves it out. */
  title?: React.ReactNode;
}) {
  return (
    <main
      data-slot="centred-page"
      className={cn(
        "box-border flex min-h-svh flex-col items-center justify-center gap-6 p-6",
        className,
      )}
      {...props}
    >
      <div className="flex w-full max-w-sm flex-col gap-6">
        <div className="flex flex-col items-center gap-1 text-center">
          <Text as="div" variant="subheading">
            {PRODUCT_NAME}
          </Text>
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
