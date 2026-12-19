import { useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { authClient } from "./auth.ts";
import { SIGN_OUT_REASON } from "./reasons.ts";
import { endSession } from "./signOut.ts";
import { clearPassword } from "./signInDraft.ts";

interface FailedProps {
  /** The sign-out is on its way again. */
  retrying: boolean;
  onRetry: () => void;
  /** Escape or the cross: the Student stays signed in. */
  onClose: () => void;
}

/** The window over the page when the sign-out failed: the reason in Russian and one button, «Повторить». */
export function SignOutFailed({ retrying, onRetry, onClose }: FailedProps) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent closeLabel="Закрыть" className="print:hidden">
        <DialogHeader>
          <DialogTitle>{SIGN_OUT_REASON.title}</DialogTitle>
          <DialogDescription>{SIGN_OUT_REASON.text}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" disabled={retrying} onClick={onRetry}>
            Повторить
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** «Выйти»: ends the session on this device. A failure opens a window with the reason and «Повторить». */
export function SignOutButton() {
  const [working, setWorking] = useState(false);
  const [failed, setFailed] = useState(false);

  async function signOut() {
    setWorking(true);
    const ended = await endSession({
      signOut: () => authClient.signOut(),
      clearPassword,
      reload: () => window.location.replace("/"),
    });
    // After a sign-out the page reloads, so the button stays disabled until then.
    if (!ended) {
      setWorking(false);
      setFailed(true);
    }
  }

  return (
    <>
      <Button type="button" variant="outline" size="sm" disabled={working} onClick={signOut}>
        Выйти
      </Button>
      {failed && (
        <SignOutFailed retrying={working} onRetry={signOut} onClose={() => setFailed(false)} />
      )}
    </>
  );
}
