import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { admin, username } from "better-auth/plugins";
import { drizzle } from "drizzle-orm/d1";
import { z } from "zod";
import * as schema from "../../db/auth-schema.ts";
import type { Env } from "../../shared/env.ts";
import { EMAIL_STAYS } from "../../shared/reasons.ts";
import { isInternalEmail } from "./account.ts";
import { ac, roles } from "./permissions.ts";

// An optional field of the page «Мои данные»: an empty value is fine, a longer one is refused.
// The inputs of the page stop at the same length (apps/web/src/scopes/auth/myData.ts).
const accountField = (limit: number) => ({
  type: "string" as const,
  required: false as const,
  validator: { input: z.string().max(limit) },
});

// «Мои данные» lets an account with only a login add an e-mail. Better Auth changes any address
// that is not verified, and no address is, so every other change stops here.
const onlyFirstEmail = createAuthMiddleware(async (ctx) => {
  if (ctx.path !== "/change-email") return;
  const session = await getSessionFromCtx(ctx);
  // Without a session the endpoint itself answers 401.
  if (!session) return;
  const { newEmail } = ctx.body as { newEmail?: unknown };
  if (isInternalEmail(session.user.email) && !isInternalEmail(String(newEmail).toLowerCase())) {
    return;
  }
  throw new APIError("BAD_REQUEST", { message: EMAIL_STAYS });
});

// Built per request: Workers bindings (DB, secrets) only exist inside a request.
export function createAuth(
  env: Pick<
    Env,
    | "DB"
    | "BETTER_AUTH_SECRET"
    | "BETTER_AUTH_URL"
    | "BETTER_AUTH_TRUSTED_ORIGINS"
    | "TEST_PASSWORD_HASH"
  >,
) {
  // Only a pair of functions counts; any other value leaves the real hash in place.
  const test = env.TEST_PASSWORD_HASH;
  const password =
    typeof test?.hash === "function" && typeof test.verify === "function"
      ? { hash: test.hash, verify: test.verify }
      : undefined;
  return betterAuth({
    database: drizzleAdapter(drizzle(env.DB), { provider: "sqlite", schema }),
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    trustedOrigins: (env.BETTER_AUTH_TRUSTED_ORIGINS ?? "")
      .split(",")
      .map((o) => o.trim())
      .filter(Boolean),
    emailAndPassword: { enabled: true, ...(password && { password }) },
    user: {
      changeEmail: { enabled: true, updateEmailWithoutVerification: true },
      additionalFields: {
        firstName: accountField(100),
        lastName: accountField(100),
        phone: accountField(32),
        country: accountField(100),
      },
    },
    hooks: { before: onlyFirstEmail },
    // Roles only; no admin screens. A role is granted with `mise run team:grant <email>`.
    // `username` is the login of a learner of a class: 3–30 Latin letters, digits, «.» or «_».
    plugins: [admin({ ac, roles, defaultRole: "user" }), username()],
  });
}
