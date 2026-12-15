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
import { buildPlist } from "./plist.ts";
import { buildApiVars, buildProdVars, buildWorkerEnv, parseVars } from "./vars.ts";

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
  // plist <plist path> <label> <log path> <mise path> <script> [HH:MM: run once a day]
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
  default:
    console.error(`unknown command: ${command ?? ""}`);
    process.exit(2);
}
