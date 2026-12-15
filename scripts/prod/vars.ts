// Pure logic of `mise run prod:install` and the API launcher: vars files and trusted origins.
// No file access here, so the tests can cover it; cli.ts does the reading and writing.

export const PROD_HOST = "repetitor.local";
export const PROD_PORT = 8080;
export const PROD_URL = `http://${PROD_HOST}:${PROD_PORT}`;

function lineKey(line: string): string | undefined {
  const match = /^([A-Za-z_][A-Za-z0-9_]*)=/.exec(line);
  return match?.[1];
}

export function parseVars(text: string): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const key = lineKey(line);
    if (key) vars[key] = line.slice(key.length + 1);
  }
  return vars;
}

/**
 * Puts each non-empty value in the file text, keeping every other line as it is.
 * With `replace` false a key that already has a value is left alone: that is how a secret survives.
 */
function upsert(existing: string, values: Record<string, string>, replace: boolean): string {
  const lines = existing === "" ? [] : existing.replace(/\n$/, "").split("\n");
  for (const [key, value] of Object.entries(values)) {
    if (value === "") continue;
    const at = lines.findIndex((line) => lineKey(line) === key);
    if (at === -1) lines.push(`${key}=${value}`);
    else if (replace || parseVars(lines[at]!)[key] === "") lines[at] = `${key}=${value}`;
  }
  return lines.length === 0 ? "" : `${lines.join("\n")}\n`;
}

export interface ProdVarsInput {
  /** Value for DEEPINFRA_API_KEY, from the development vars file; empty when there is none. */
  deepinfraKey: string;
  /** Called only when the secret is missing. */
  newSecret: () => string;
  /** Called only when the token is missing. */
  newToken: () => string;
}

const PROD_VARS_HEADER = "# AiRepetitor production settings. Never commit this file.\n";

/** Adds what `prod.vars` lacks. A value that exists is never replaced. */
export function buildProdVars(existing: string, input: ProdVarsInput): string {
  const have = parseVars(existing);
  const secret = have.BETTER_AUTH_SECRET || input.newSecret();
  const token = have.WORKER_TOKEN || input.newToken();
  const base = existing === "" ? PROD_VARS_HEADER : existing;
  return upsert(
    base,
    {
      BETTER_AUTH_SECRET: secret,
      BETTER_AUTH_URL: PROD_URL,
      WORKER_TOKEN: token,
      DEEPINFRA_API_KEY: input.deepinfraKey,
    },
    false,
  );
}

const WORKER_ENV_HEADER = "# AiRepetitor worker settings (read by the launchd agent).\n";

/** The worker's settings follow `prod.vars`; other lines of the file stay. */
export function buildWorkerEnv(existing: string, prodVars: string, apiUrl: string): string {
  const prod = parseVars(prodVars);
  return upsert(
    existing === "" ? WORKER_ENV_HEADER : existing,
    {
      API_URL: apiUrl,
      WORKER_TOKEN: prod.WORKER_TOKEN ?? "",
      DEEPINFRA_API_KEY: prod.DEEPINFRA_API_KEY ?? "",
    },
    true,
  );
}

/** Origins that may sign in: the `.local` name, the Mac's current IP and `localhost`. */
export function buildTrustedOrigins(ip: string): string {
  const hosts = [PROD_HOST, ...(ip === "" ? [] : [ip]), "localhost"];
  return hosts.map((host) => `http://${host}:${PROD_PORT}`).join(",");
}

/** The file the API reads as `.dev.vars`: `prod.vars` plus the trusted origins of this moment. */
export function buildApiVars(prodVars: string, ip: string): string {
  return upsert(prodVars, { BETTER_AUTH_TRUSTED_ORIGINS: buildTrustedOrigins(ip) }, true);
}
