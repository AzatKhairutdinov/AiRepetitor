/** A notice above or inside a screen, with an optional title, in an info, error, right or wrong look. */
import type * as React from "react";
import { Alert, AlertDescription, AlertTitle } from "../ui/alert.tsx";

const VARIANT = { info: "default", error: "destructive", right: "right", wrong: "wrong" } as const;

function Banner({
  tone = "info",
  title,
  children,
  ...props
}: Omit<React.ComponentProps<typeof Alert>, "variant" | "title"> & {
  tone?: "info" | "error" | "right" | "wrong";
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
