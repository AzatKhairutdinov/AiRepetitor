// A failed request of «Тренажёр»: the reason and the one button that fixes it.
import { Banner } from "@/components/kit/banner.tsx";
import { Button } from "@/components/ui/button.tsx";

/** The request got no answer. */
export const NO_LINK = "Нет связи с сервером. Проверьте интернет.";
/** The server answered with an error that gives no reason. */
export const FAILED = "Что-то пошло не так на сервере.";

export interface Problem {
  reason: string;
  /** The text of the button. */
  action: string;
  run: () => void;
}

export function Failure({ reason, action, run }: Problem) {
  return (
    <div className="flex flex-col items-start gap-3">
      <Banner tone="error">{reason}</Banner>
      <Button type="button" onClick={run}>
        {action}
      </Button>
    </div>
  );
}
