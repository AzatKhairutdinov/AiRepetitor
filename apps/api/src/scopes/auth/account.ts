// What the app knows about an account beside its notebooks: its Tutor state, login and e-mail.
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { user } from "../../db/auth-schema.ts";
import { tutorAccess } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";

/** The end of the address that an account with only a login gets. Nobody sees the address. */
const INTERNAL_EMAIL_DOMAIN = "@login.invalid";

export const internalEmail = () => `${crypto.randomUUID()}${INTERNAL_EMAIL_DOMAIN}`;
export const isInternalEmail = (email: string) => email.endsWith(INTERNAL_EMAIL_DOMAIN);

type User = typeof user.$inferSelect;

const loginOf = (row: Pick<User, "username" | "displayUsername">) =>
  row.displayUsername || row.username;

/** The name of a person for others: «Имя» and «Фамилия», else the login or the e-mail. */
export function shownName(
  row: Pick<User, "firstName" | "lastName" | "username" | "displayUsername" | "email">,
): string {
  return [row.firstName, row.lastName].filter(Boolean).join(" ") || loginOf(row) || row.email;
}

export async function accountState(env: Env, userId: string) {
  const [row] = await drizzle(env.DB)
    .select({
      email: user.email,
      username: user.username,
      displayUsername: user.displayUsername,
      access: tutorAccess.email,
    })
    .from(user)
    // `tutor_access` holds lower-case addresses.
    .leftJoin(tutorAccess, eq(tutorAccess.email, sql`lower(${user.email})`))
    .where(eq(user.id, userId));
  const login = row && loginOf(row);
  const email = row && !isInternalEmail(row.email) ? row.email : undefined;
  return {
    tutor: Boolean(row?.access),
    ...(login && { login }),
    ...(email && { email }),
  };
}
