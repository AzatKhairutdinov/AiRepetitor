import { Banner } from "@/components/kit/banner.tsx";
import { Button } from "@/components/ui/button.tsx";
import { REASONS, type SaveOutcome } from "./reasons.ts";

interface SaveBannerProps {
  outcome: SaveOutcome | null;
  /** The revision the Team sees now; a saved outcome names it. */
  revision: number;
  onRetry: () => void;
  onReload: () => void;
}

/** What the Team sees after a save: the new revision, a request to reload after a 409, or a reason with «Повторить». */
export function SaveBanner({ outcome, revision, onRetry, onReload }: SaveBannerProps) {
  if (!outcome) return null;
  if (outcome.kind === "saved")
    return <Banner role="status">Сохранено. Ревизия {revision}.</Banner>;
  if (outcome.kind === "conflict")
    return (
      <Banner tone="error" role="alert">
        {REASONS.conflict}
        <div className="mt-2">
          <Button size="sm" onClick={onReload}>
            Перезагрузить
          </Button>
        </div>
      </Banner>
    );
  return (
    <Banner tone="error" role="alert">
      {outcome.reason}
      <div className="mt-2">
        <Button size="sm" onClick={onRetry}>
          Повторить
        </Button>
      </div>
    </Banner>
  );
}
