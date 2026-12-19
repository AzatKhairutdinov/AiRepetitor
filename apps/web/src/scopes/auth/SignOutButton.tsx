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
import { SIGN_OUT_REASON, type SignOutFailure } from "./reasons.ts";
import { endSession } from "./signOut.ts";
import { clearPassword } from "./signInDraft.ts";

interface FailedProps {
  /** Why it failed: no answer from the network, or an error from the server. */
  reason: SignOutFailure;
  /** The sign-out is on its way again. */
  retrying: boolean;
  onRetry: () => void;
  /** Escape or the cross: the Student stays signed in. */
  onClose: () => void;
}

/** The window over the page when the sign-out failed: the reason in Russian and one button, «Повторить». */
export function SignOutFailed({ reason, retrying, onRetry, onClose }: FailedProps) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent closeLabel="Закрыть" className="print:hidden">
        <DialogHeader>
          <DialogTitle>{SIGN_OUT_REASON.title}</DialogTitle>
          <DialogDescription>{SIGN_OUT_REASON[reason]}</DialogDescription>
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

interface SignOutButtonProps {
  /** The look of the button: bordered in the header, a link in a card. */
  variant?: "outline" | "link";
}

/** «Выйти»: ends the session on this device. A failure opens a window with the reason and «Повторить». */
export function SignOutButton({ variant = "outline" }: SignOutButtonProps) {
  const [working, setWorking] = useState(false);
  const [failure, setFailure] = useState<SignOutFailure | null>(null);

  async function signOut() {
    setWorking(true);
    const result = await endSession({
      signOut: () => authClient.signOut(),
      clearPassword,
      reload: () => window.location.replace("/"),
    });
    // After a sign-out the page reloads, so the button stays disabled until then.
    if (result !== "ended") {
      setWorking(false);
      setFailure(result);
    }
  }

  return (
    <>
      <Button type="button" variant={variant} size="sm" disabled={working} onClick={signOut}>
        Выйти
      </Button>
      {failure && (
        <SignOutFailed
          reason={failure}
          retrying={working}
          onRetry={signOut}
          onClose={() => setFailure(null)}
        />
      )}
    </>
  );
}
