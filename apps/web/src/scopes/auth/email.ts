/**
 * The e-mail to show: none for the internal address of an account with only a login
 * (apps/api/src/scopes/auth/account.ts).
 */
export const shownEmail = (email: string | undefined) =>
  email?.endsWith("@login.invalid") ? undefined : email;
