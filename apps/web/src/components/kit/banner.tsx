/** A notice above or inside a screen, with an optional title, in an info or an error look. */
import type * as React from "react";
import { Alert, AlertDescription, AlertTitle } from "../ui/alert.tsx";

function Banner({
  tone = "info",
  title,
  children,
  ...props
}: Omit<React.ComponentProps<typeof Alert>, "variant" | "title"> & {
  tone?: "info" | "error";
  title?: React.ReactNode;
}) {
  return (
    <Alert variant={tone === "error" ? "destructive" : "default"} {...props}>
      {title && <AlertTitle>{title}</AlertTitle>}
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  );
}

export { Banner };
