import { useEffect } from "react";
import { authClient } from "./auth.ts";
import { clearPassword } from "./signInDraft.ts";

export { accountRoutes } from "./routes.tsx";
export { SignIn } from "./SignIn.tsx";
export { SignOutButton, useSignOut } from "./SignOutButton.tsx";

/** The session of the signed-in account, as the shell's session gate reads it. A session erases the saved sign-in password. */
export const useSession = () => {
  const session = authClient.useSession();
  const signedIn = Boolean(session.data);
  useEffect(() => {
    if (signedIn) clearPassword();
  }, [signedIn]);
  return session;
};
