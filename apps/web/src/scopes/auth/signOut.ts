import type { SignOutFailure } from "./reasons.ts";

/** What ending a session needs from the browser and the auth client, so a test can stand in for them. */
export interface SignOutDeps {
  /** Ends the session on this device; the answer holds an `error` when the server refused. */
  signOut: () => Promise<{ error?: unknown }>;
  /** Erases the saved sign-in password. */
  clearPassword: () => void;
  /** Loads the app again, so the next person sees no data of this account. */
  reload: () => void;
}

/**
 * Ends the session on this device, then erases the saved password and reloads.
 * When the sign-out fails it changes nothing and says why: "network" when the call got no answer, "server" when the server answered with an error.
 */
export async function endSession({
  signOut,
  clearPassword,
  reload,
}: SignOutDeps): Promise<"ended" | SignOutFailure> {
  try {
    const result = await signOut();
    if (result.error) return "server";
  } catch {
    return "network";
  }
  clearPassword();
  reload();
  return "ended";
}
