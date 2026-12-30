import { useEffect } from "react";
import { authClient } from "./auth.ts";
import { markSignedIn } from "./browserMarks.ts";
import { clearPassword } from "./signInDraft.ts";

export { shownEmail } from "./email.ts";
export { accountRoutes, entryRoutes, joinRoutes, startRoutes } from "./routes.tsx";
export { SignIn } from "./SignIn.tsx";
export { SignOutButton, useSignOut } from "./SignOutButton.tsx";

/** The session of the signed-in account, as the shell's session gate reads it. A session erases the saved sign-in password and marks the browser, so «Вход» opens first next time. */
export const useSession = () => {
  const session = authClient.useSession();
  const signedIn = Boolean(session.data);
  useEffect(() => {
    if (!signedIn) return;
    clearPassword();
    markSignedIn();
  }, [signedIn]);
  return session;
};
