/** A small label for the state of a thing: waiting, in progress, done or failed. */
import type * as React from "react";
import { Badge } from "../ui/badge.tsx";

const VARIANT = {
  waiting: "outline",
  progress: "secondary",
  done: "default",
  failed: "destructive",
} as const;

function StatusBadge({
  tone,
  ...props
}: Omit<React.ComponentProps<typeof Badge>, "variant" | "asChild"> & {
  tone: keyof typeof VARIANT;
}) {
  return <Badge data-status={tone} variant={VARIANT[tone]} {...props} />;
}

export { StatusBadge };
