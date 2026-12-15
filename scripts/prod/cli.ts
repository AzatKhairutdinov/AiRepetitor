// Glue for the prod:* scripts: reads and writes files, calls the pure modules.
// Run by the bash scripts as `node scripts/prod/cli.ts <command> ...`. Never prints a secret.
import { randomBytes } from "node:crypto";
import {
  chmodSync,
  existsSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import { backupNames, backupsToRemove, chooseBackup } from "./backups.ts";
import { checkRunState, decide, parseList, parseRemote, releasesToRemove } from "./deploy.ts";
import type { CheckState } from "./deploy.ts";
import { buildPlist } from "./plist.ts";
import { reportAccount, teamGrantSql } from "./teamGrant.ts";
import { buildApiVars, buildProdVars, buildWorkerEnv, parseVars } from "./vars.ts";
import { decideWorkerBuild } from "./worker.ts";

const read = (path: string) => (existsSync(path) ? readFileSync(path, "utf-8") : "");

/** Writes through a temp file so a reader never sees half a file. Returns whether the text changed. */
function writeIfChanged(path: string, text: string, mode: number): boolean {
  const same = existsSync(path) && read(path) === text;
  if (!same) {
    const tmp = `${path}.tmp-${process.pid}`;
    writeFileSync(tmp, text, { mode });
    renameSync(tmp, path);
  }
  chmodSync(path, mode);
  return !same;
}

const GITHUB_ATTEMPTS = 3;

/** Reads the `check` run of a commit from the public GitHub API (no token). Retries a network error, 429 and 5xx. */
async function fetchCheckState(origin: string, sha: string): Promise<CheckState> {
  const remote = parseRemote(origin);
  if (!remote) throw new Error(`origin is not a GitHub address: ${origin}`);
  const url = `https://api.github.com/repos/${remote.owner}/${remote.repo}/commits/${sha}/check-runs?check_name=check`;
  let failure = "";
  for (let attempt = 1; attempt <= GITHUB_ATTEMPTS; attempt++) {
    if (attempt > 1) await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
    try {
      const res = await fetch(url, {
        headers: { Accept: "application/vnd.github+json", "User-Agent": "airepetitor-deploy" },
        signal: AbortSignal.timeout(20_000),
      });
      if (res.ok) return checkRunState(await res.json());
      failure = `GitHub answered ${res.status}`;
      if (res.status !== 429 && res.status < 500) break;
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
    }
  }
  throw new Error(`cannot read the check run of ${sha}: ${failure}`);
}

const [command, ...args] = process.argv.slice(2);
const arg = (i: number) => args[i] ?? "";
const entries = (dir: string) => (existsSync(dir) ? readdirSync(dir) : []);

switch (command) {
  // prod-vars <prod.vars> <dev .dev.vars>
  case "prod-vars": {
    const existed = existsSync(arg(0));
    const deepinfraKey = parseVars(read(arg(1))).DEEPINFRA_API_KEY ?? "";
    const text = buildProdVars(read(arg(0)), {
      deepinfraKey,
      newSecret: () => randomBytes(32).toString("base64"),
      newToken: () => randomBytes(32).toString("hex"),
    });
    const changed = writeIfChanged(arg(0), text, 0o600);
    console.log(!changed ? "unchanged" : existed ? "updated" : "created");
    if (parseVars(text).DEEPINFRA_API_KEY === undefined) {
      console.error(
        "note: no DEEPINFRA_API_KEY in apps/api/.dev.vars; the Tutor stays unavailable",
      );
    }
    break;
  }
  // worker-env <worker.env> <prod.vars> <api url>
  case "worker-env": {
    const text = buildWorkerEnv(read(arg(0)), read(arg(1)), arg(2));
    console.log(writeIfChanged(arg(0), text, 0o600) ? "changed" : "unchanged");
    break;
  }
  // api-vars <prod.vars> <ip or empty> <target>
  case "api-vars": {
    writeIfChanged(arg(2), buildApiVars(read(arg(0)), arg(1)), 0o600);
    break;
  }
  // plist <plist path> <label> <log path> <mise path> <script> [HH:MM: run once a day | seconds between runs]
  case "plist": {
    const mise = arg(3);
    const time = /^(\d{1,2}):(\d{2})$/.exec(arg(5));
    const plist = buildPlist({
      label: arg(1),
      program: ["/bin/bash", arg(4)],
      env: {
        MISE: mise,
        PATH: [dirname(mise), "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"].join(":"),
      },
      logPath: arg(2),
      daily: time ? { hour: Number(time[1]), minute: Number(time[2]) } : undefined,
      everySeconds: time ? undefined : Number(arg(5)) || undefined,
    });
    console.log(writeIfChanged(arg(0), plist, 0o644) ? "changed" : "unchanged");
    break;
  }
  // backups-list <backups dir>: the dated folders, newest first, one per line
  case "backups-list":
    for (const name of backupNames(entries(arg(0)))) console.log(name);
    break;
  // backups-remove <backups dir>: the dated folders beyond the 14 newest, one per line
  case "backups-remove":
    for (const name of backupsToRemove(entries(arg(0)))) console.log(name);
    break;
  // backups-choose <backups dir> <name>: prints the name, or refuses with exit code 1
  case "backups-choose":
    try {
      console.log(chooseBackup(entries(arg(0)), arg(1)));
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    }
    break;
  // decide <origin url> <commit> <deployed file> <failed file>
  // Prints "deploy <reason>" or "skip <reason>". Exits 1 when GitHub cannot be read.
  case "decide": {
    try {
      const decision = await decide({
        head: arg(1),
        deployed: parseList(read(arg(2))),
        failed: parseList(read(arg(3))),
        checkState: () => fetchCheckState(arg(0), arg(1)),
      });
      console.log(`${decision.deploy ? "deploy" : "skip"} ${decision.reason}`);
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    }
    break;
  }
  // prune <current> <previous> <release names, newest first...>
  // Prints the releases to delete, one per line.
  case "prune": {
    for (const name of releasesToRemove(args.slice(2), [arg(0), arg(1)])) console.log(name);
    break;
  }
  // worker-build <old tree or empty> <new tree or empty> <installed: yes|no>
  // Prints "build <reason>" or "skip <reason>".
  case "worker-build": {
    const decision = decideWorkerBuild({
      oldTree: arg(0),
      newTree: arg(1),
      installed: arg(2) === "yes",
    });
    console.log(`${decision.build ? "build" : "skip"} ${decision.reason}`);
    break;
  }

  // team-grant-sql <email>: prints the command text, or refuses with exit code 1
  case "team-grant-sql":
    try {
      console.log(teamGrantSql(arg(0)));
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    }
    break;
  // team-grant-report <email> <wrangler json file>: prints the account, or refuses with exit code 1
  case "team-grant-report":
    try {
      console.log(reportAccount(read(arg(1)), arg(0)));
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    }
    break;
  default:
    console.error(`unknown command: ${command ?? ""}`);
    process.exit(2);
}
