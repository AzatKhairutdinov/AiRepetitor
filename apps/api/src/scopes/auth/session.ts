import type { Context } from "hono";
import { createAuth } from "./auth.ts";
import type { Env } from "../../shared/env.ts";

/** The signed-in Learner's user id, or null when there is no valid session. */
export async function currentUserId(c: Context): Promise<string | null> {
  const env = c.env as Env;
  const session = await createAuth(env).api.getSession({ headers: c.req.raw.headers });
  return session?.user.id ?? null;
}

/** Whether the request holds a live session. It does not renew it: nobody gets a new cookie here. */
export async function isSignedIn(c: Context): Promise<boolean> {
  const env = c.env as Env;
  const session = await createAuth(env).api.getSession({
    headers: c.req.raw.headers,
    query: { disableRefresh: true },
  });
  return session !== null;
}

export const unauthorized = (c: Context) => c.json({ message: "Нужно войти" }, 401);
