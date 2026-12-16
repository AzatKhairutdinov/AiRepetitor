import { authClient } from "./auth.ts";

export { SignIn } from "./SignIn.tsx";

/** The session of the signed-in account, as the shell's session gate reads it. */
export const useSession = () => authClient.useSession();
