/** What ending a session needs from the browser and the auth client, so a test can stand in for them. */
export interface SignOutDeps {
  /** Ends the session on this device; the answer holds an `error` when the server refused. */
  signOut: () => Promise<{ error?: unknown }>;
  /** Erases the saved sign-in password. */
  clearPassword: () => void;
  /** Loads the app again, so the next person sees no data of this account. */
  reload: () => void;
}

/** Ends the session on this device, then erases the saved password and reloads. Returns false, changing nothing, when the sign-out fails. */
export async function endSession({ signOut, clearPassword, reload }: SignOutDeps) {
  try {
    const result = await signOut();
    if (result.error) return false;
  } catch {
    return false;
  }
  clearPassword();
  reload();
  return true;
}
