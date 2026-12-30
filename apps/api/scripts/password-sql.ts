// The SQL of `password-set.ts`: it writes the `credential` row of `account`, as the sign-up of
// Better Auth does.
const quoted = (value: string) => `'${value.replaceAll("'", "''")}'`;

/** `who` is an e-mail or a login. The last statement returns the account that it names, if any. */
export function passwordStatements(who: string, hash: string, now: number): string[] {
  const named = `(lower(email) = lower(${quoted(who)}) OR lower(username) = lower(${quoted(who)}))`;
  return [
    `UPDATE account SET password = ${quoted(hash)}, updated_at = ${now}
      WHERE provider_id = 'credential' AND user_id IN (SELECT id FROM user WHERE ${named})`,
    // An account with no password yet gets one.
    `INSERT INTO account (id, account_id, provider_id, user_id, password, updated_at)
      SELECT lower(hex(randomblob(16))), id, 'credential', id, ${quoted(hash)}, ${now} FROM user
      WHERE ${named} AND NOT EXISTS
        (SELECT 1 FROM account WHERE account.user_id = user.id AND provider_id = 'credential')`,
    `SELECT id FROM user WHERE ${named}`,
  ];
}
