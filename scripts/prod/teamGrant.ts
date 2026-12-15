// Pure logic of `mise run prod:team:grant`: the email check, the SQL text and the report of the result.
// No file access here, so the tests can cover it; cli.ts and team-grant.sh do the rest.

/** Letters, digits and `. _ % + -` before the `@`; dotted labels after it. No quote, space or `;` can pass. */
const EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;

/** The email as the database stores it (Better Auth keeps emails in lower case). Throws when it is not an email. */
export function checkEmail(input: string): string {
  const email = input.trim();
  if (!EMAIL.test(email)) {
    throw new Error(`not an email: ${input}`);
  }
  return email.toLowerCase();
}

/** The command text: the same UPDATE and SELECT as scripts/team-grant.sh, with the checked email. */
export function teamGrantSql(input: string): string {
  const email = checkEmail(input).replaceAll("'", "''");
  return `UPDATE user SET role = 'team' WHERE email = '${email}'; SELECT email, role FROM user WHERE email = '${email}';`;
}

/**
 * The line to show the owner, from the `wrangler d1 execute --json` output.
 * Throws when no account has this email, so the owner sees the grant did nothing.
 * When the output cannot be read, returns it as it is: the owner still sees the account.
 */
export function reportAccount(output: string, input: string): string {
  const email = checkEmail(input);
  let rows: unknown;
  try {
    const statements: unknown = JSON.parse(output);
    const last = Array.isArray(statements) ? (statements[statements.length - 1] as unknown) : null;
    rows = (last as { results?: unknown } | null)?.results;
  } catch {
    return output.trim();
  }
  if (!Array.isArray(rows)) return output.trim();
  const account = rows[0] as { email?: unknown; role?: unknown } | undefined;
  if (account === undefined) {
    throw new Error(`no account with the email ${email}; nothing changed`);
  }
  return `${String(account.email)}  role: ${String(account.role)}`;
}
