// Sets a new password for an account: mise run password:set <e-mail or login> [--prod].
// It asks for the password without showing it and writes only its hash. Without --prod it writes
// to the local D1.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { hashPassword } from "better-auth/crypto";
import { passwordStatements } from "./password-sql.ts";

/** The lengths that the sign-up takes. */
const SHORTEST = 8;
const LONGEST = 128;

const root = path.join(import.meta.dirname, "../../..");

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

async function askHidden(question: string) {
  process.stdout.write(question);
  const silent = new Writable({ write: (_chunk, _encoding, done) => done() });
  const line = createInterface({ input: process.stdin, output: silent, terminal: true });
  const answer = await line.question("");
  line.close();
  process.stdout.write("\n");
  return answer;
}

/** Runs SQL on the D1 of this computer, or on the D1 of production inside its container. */
function execute(sql: string, prod: boolean) {
  const query = ["d1", "execute", "DB", "--local", "--json", "--command", sql];
  const inContainer = ["compose", "-f", "deploy/compose.yaml", "exec", "-T", "-w", "/app/apps/api"];
  const data = ["--persist-to", "/data", "--config", "wrangler.prod.toml"];
  const [command, args, cwd] = prod
    ? [
        "docker",
        [...inContainer, "app", "/app/node_modules/.bin/wrangler", ...query, ...data],
        root,
      ]
    : ["pnpm", ["exec", "wrangler", ...query], path.join(root, "apps/api")];
  const { status, stdout } = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
  if (status !== 0) fail(`the database refused the change\n${stdout ?? ""}`);
  return JSON.parse(stdout) as { results: unknown[] }[];
}

const [who, where, ...rest] = process.argv.slice(2);
if (!who || (where && where !== "--prod") || rest.length) {
  fail("usage: mise run password:set <e-mail or login> [--prod]");
}
if (!process.stdin.isTTY) fail("run it in a terminal: it asks for the password");

const password = await askHidden("New password: ");
if (password.length < SHORTEST || password.length > LONGEST) {
  fail(`the password needs ${SHORTEST} to ${LONGEST} characters`);
}
if ((await askHidden("The same password again: ")) !== password) fail("the two differ");

const statements = passwordStatements(who, await hashPassword(password), Date.now());
const found = execute(statements.join(";\n"), where === "--prod").at(-1)!.results;
if (!found.length) fail(`no account for ${who}`);
console.log(`the password of ${who} is set`);
