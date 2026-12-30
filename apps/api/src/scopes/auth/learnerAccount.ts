// The account of a class learner: a login and a password, with no e-mail. Better Auth asks every
// account for an e-mail, so the server gives it an internal address that nobody sees.
import { APIError } from "better-auth/api";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { user } from "../../db/auth-schema.ts";
import type { Env } from "../../shared/env.ts";
import { internalEmail } from "./account.ts";
import { createAuth } from "./auth.ts";

/**
 * Makes the account and signs it in: its id and the cookies of its session. Null when the login is
 * taken. `name` is what the Tutor calls the learner.
 */
export async function createLearnerAccount(
  env: Env,
  { login, password, name }: { login: string; password: string; name: string },
): Promise<{ userId: string; cookies: string[] } | null> {
  try {
    const { headers, response } = await createAuth(env).api.signUpEmail({
      body: { email: internalEmail(), password, name, firstName: name, username: login },
      returnHeaders: true,
    });
    return { userId: response.user.id, cookies: headers.getSetCookie() };
  } catch (error) {
    if (error instanceof APIError && error.body?.code === "USERNAME_IS_ALREADY_TAKEN") return null;
    throw error;
  }
}

/**
 * Sets the password of an account that has a login and no e-mail, ends its sessions and signs it in
 * anew: the cookies of the new session. The caller checks that the link may do this.
 */
export async function setLoginPassword(
  env: Env,
  userId: string,
  password: string,
): Promise<string[]> {
  const auth = createAuth(env);
  const context = await auth.$context;
  const [account] = await drizzle(env.DB)
    .select({ username: user.username })
    .from(user)
    .where(eq(user.id, userId));
  await context.internalAdapter.updatePassword(userId, await context.password.hash(password));
  await context.internalAdapter.deleteUserSessions(userId);
  const { headers } = await auth.api.signInUsername({
    body: { username: account!.username!, password },
    returnHeaders: true,
  });
  return headers.getSetCookie();
}
