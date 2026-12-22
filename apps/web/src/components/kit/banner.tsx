/** A notice above or inside a screen, with an optional title, in an info, error, right, wrong or hint look. */
import type * as React from "react";
import { Alert, AlertDescription, AlertTitle } from "../ui/alert.tsx";

const VARIANT = {
  info: "default",
  error: "destructive",
  right: "right",
  wrong: "wrong",
  hint: "hint",
} as const;

function Banner({
  tone = "info",
  title,
  children,
  ...props
}: Omit<React.ComponentProps<typeof Alert>, "variant" | "title"> & {
  tone?: keyof typeof VARIANT;
  title?: React.ReactNode;
}) {
  return (
    <Alert variant={VARIANT[tone]} {...props}>
      {title && <AlertTitle>{title}</AlertTitle>}
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  );
}

export { Banner };
