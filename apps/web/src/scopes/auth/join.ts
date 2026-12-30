import { PASSWORD_MIN } from "./entry.ts";
import { ENTRY_FAILURE, ENTRY_REASON } from "./reasons.ts";

/** A login: 3–30 Latin letters, digits, «.» or «_», as the server checks it. */
const LOGIN_RULE = /^[A-Za-z0-9._]{3,30}$/;
const PASSWORD_MAX = 128;

/** What the sheet of a link says, and the field it is about. */
export interface JoinProblem {
  field?: "login" | "password";
  text: string;
  /** The link is not what the page shows any more: the page reads it again. */
  stale?: boolean;
}

/** What breaks the rules of a new password; null for a good one. */
export function checkNewPassword(password: string): JoinProblem | null {
  const problem = (text: string) => ({ field: "password" as const, text });
  if (!password) return problem(ENTRY_REASON.newPasswordEmpty);
  if (password.length < PASSWORD_MIN) return problem(ENTRY_REASON.short);
  if (password.length > PASSWORD_MAX) return problem(ENTRY_REASON.long);
  return null;
}

/** The first field of a new account to fix before anything is sent; null when the form can go. */
export function checkNewAccount(login: string, password: string): JoinProblem | null {
  if (!login) return { field: "login", text: ENTRY_REASON.loginEmpty };
  if (!LOGIN_RULE.test(login)) return { field: "login", text: ENTRY_REASON.loginForm };
  return checkNewPassword(password);
}

/** Sends one step of the entry by a link: null when it went through, else what the sheet says. */
export async function sendByLink(
  send: () => Promise<{ status: number; data: unknown }>,
  button: string,
): Promise<JoinProblem | null> {
  try {
    const { status, data } = await send();
    if (status < 300) return null;
    const { message } = data as { message?: string };
    // 409: the login is taken. 403 and 404: the link does not do this (any more).
    if (status === 409 && message) return { field: "login", text: message };
    if ((status === 403 || status === 404) && message) return { text: message, stale: true };
    return { text: ENTRY_FAILURE.server(button) };
  } catch {
    return { text: ENTRY_FAILURE.network(button) };
  }
}
