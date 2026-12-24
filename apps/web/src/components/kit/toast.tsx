/** A short message fixed at the bottom of the screen with one action, e.g. to take a change back. */
import { Button } from "../ui/button.tsx";

/**
 * The part stays on the screen while it has no message, so that a screen reader says the message that
 * comes into it. The room it takes at the end of the page lets the last lines scroll above the bar.
 */
function Toast({
  message,
  action,
  onAction,
}: {
  /** None hides the bar. */
  message?: string;
  /** The text of the button, e.g. «Отменить». */
  action?: string;
  onAction?: () => void;
}) {
  return (
    <div role="status" data-slot="toast" className="print:hidden">
      {message && (
        <>
          <div aria-hidden="true" className="h-24" />
          <div className="fixed inset-x-3 bottom-6 z-40 mx-auto box-border flex w-fit max-w-xl items-center gap-2 rounded-3xl bg-foreground py-1.5 pr-2 pl-5 text-background shadow-glass">
            <span className="min-w-0 wrap-break-word">{message}</span>
            {action && (
              <Button type="button" variant="inverse" size="choice" onClick={onAction}>
                {action}
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export { Toast };
