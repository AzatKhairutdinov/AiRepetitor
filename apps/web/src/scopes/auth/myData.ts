import type { EMAIL_REASON, MY_DATA_REASON, PASSWORD_REASON } from "./reasons.ts";

/** The longest value of each field; the API refuses a longer one (apps/api/src/scopes/auth/auth.ts). */
export const FIELD_LIMITS = { firstName: 100, lastName: 100, phone: 32, country: 100 } as const;

/** What an e-mail looks like, for a check before anything is sent. */
export const EMAIL_SHAPE = /^[^\s@]+@[^\s.@]+(\.[^\s.@]+)+$/;

/** The fields the Student can change on «Мои данные». */
export type MyDataValues = Record<keyof typeof FIELD_LIMITS, string>;

/** An answer of the auth client: it holds an `error` when the server refused. */
type Answer = Promise<{ error?: { code?: string } | null }>;

/** Saves the fields, without the spaces around each value. */
export async function saveMyData(
  values: MyDataValues,
  update: (values: MyDataValues) => Answer,
): Promise<"saved" | keyof typeof MY_DATA_REASON> {
  const { firstName, lastName, phone, country } = values;
  try {
    const result = await update({
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      phone: phone.trim(),
      country: country.trim(),
    });
    return result.error ? "server" : "saved";
  } catch {
    return "network";
  }
}

/**
 * Gives an account with only a login its e-mail. The server answers with success also when another
 * account has the address, so the address of the account is read again.
 */
export async function addEmail(
  typed: string,
  change: (body: { newEmail: string }) => Answer,
  read: () => Promise<string | undefined>,
): Promise<"added" | keyof typeof EMAIL_REASON> {
  const newEmail = typed.trim().toLowerCase();
  if (!newEmail) return "empty";
  if (!EMAIL_SHAPE.test(newEmail)) return "form";
  try {
    const { error } = await change({ newEmail });
    if (error) return error.code === "INVALID_EMAIL" ? "form" : "server";
    return (await read()) === newEmail ? "added" : "taken";
  } catch {
    return "network";
  }
}

/** The error codes of the server that have a reason of their own. */
const REASON_BY_CODE = new Map<string, keyof typeof PASSWORD_REASON>([
  ["INVALID_PASSWORD", "wrong"],
  ["PASSWORD_TOO_SHORT", "short"],
  ["PASSWORD_TOO_LONG", "long"],
]);

/** Changes the password. The other devices stay signed in. */
export async function changePassword(
  passwords: { currentPassword: string; newPassword: string },
  change: (body: {
    currentPassword: string;
    newPassword: string;
    revokeOtherSessions: false;
  }) => Answer,
): Promise<"changed" | keyof typeof PASSWORD_REASON> {
  try {
    const { error } = await change({ ...passwords, revokeOtherSessions: false });
    if (!error) return "changed";
    return REASON_BY_CODE.get(error.code ?? "") ?? "server";
  } catch {
    return "network";
  }
}
