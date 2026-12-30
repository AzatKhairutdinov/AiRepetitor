import type * as React from "react";
import { Banner } from "@/components/kit/banner.tsx";
import { Spread, SpreadFull } from "@/components/kit/spread.tsx";
import { Button } from "@/components/ui/button.tsx";

/** A sheet with one short message in place of a screen of the cabinet. */
export function Sheet({ children }: { children: React.ReactNode }) {
  return (
    <Spread fold={false}>
      <SpreadFull className="flex max-w-3xl flex-col items-start gap-4">{children}</SpreadFull>
    </Spread>
  );
}

/** Why something did not go through, and «Повторить» where a second try can help. */
export function Failure({ reason, onRetry }: { reason: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-start gap-2">
      <Banner tone="error">{reason}</Banner>
      {onRetry && (
        <Button type="button" onClick={onRetry}>
          Повторить
        </Button>
      )}
    </div>
  );
}
