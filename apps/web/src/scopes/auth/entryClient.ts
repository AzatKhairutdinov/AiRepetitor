import { authClient } from "./auth.ts";
import type { EntryClient } from "./entry.ts";

/** The calls of the entry sheets. A login holds no «@», so `entry.ts` tells it from an e-mail. */
export const entryClient: EntryClient = {
  signIn: (body) => authClient.signIn.email(body),
  signInByLogin: (body) => authClient.signIn.username(body),
  signUp: (body) => authClient.signUp.email(body),
};
