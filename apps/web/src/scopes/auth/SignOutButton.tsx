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

/** The look of the button: bordered, a link in a card, or a full row in the window of the name. */
type Variant = "outline" | "link" | "menu";

/**
 * «Выйти» and the window of a failed sign-out, apart: a list of the menu unmounts when it closes,
 * so the window must lie outside it.
 */
export function useSignOut(
  variant: Variant = "outline",
  reload: () => void = () => window.location.replace("/"),
) {
  const [working, setWorking] = useState(false);
  const [failure, setFailure] = useState<SignOutFailure | null>(null);

  async function signOut() {
    setWorking(true);
    const result = await endSession({
      signOut: () => authClient.signOut(),
      clearPassword,
      reload,
    });
    // After a sign-out the page reloads, so the button stays disabled until then.
    if (result !== "ended") {
      setWorking(false);
      setFailure(result);
    }
  }

  const inMenu = variant === "menu";
  return {
    button: (
      <Button
        type="button"
        variant={inMenu ? "outline" : variant}
        size={inMenu ? "choice" : "sm"}
        className={inMenu ? "w-full" : undefined}
        disabled={working}
        onClick={signOut}
      >
        {inMenu ? "Выйти из аккаунта" : "Выйти"}
      </Button>
    ),
    failure: failure && (
      <SignOutFailed
        reason={failure}
        retrying={working}
        onRetry={signOut}
        onClose={() => setFailure(null)}
      />
    ),
  };
}

/** «Выйти»: ends the session on this device. A failure opens a window with the reason and «Повторить». */
export function SignOutButton({ variant }: { variant?: Variant }) {
  const { button, failure } = useSignOut(variant);
  return (
    <>
      {button}
      {failure}
    </>
  );
}
