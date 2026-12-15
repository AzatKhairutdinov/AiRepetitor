// Glue for the prod:* scripts: reads and writes files, calls the pure modules.
// Run by the bash scripts as `node scripts/prod/cli.ts <command> ...`. Never prints a secret.
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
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
  // plist <plist path> <label> <log path> <mise path> <script>
  case "plist": {
    const mise = arg(3);
    const plist = buildPlist({
      label: arg(1),
      program: ["/bin/bash", arg(4)],
      env: {
        MISE: mise,
        PATH: [dirname(mise), "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"].join(":"),
      },
      logPath: arg(2),
    });
    console.log(writeIfChanged(arg(0), plist, 0o644) ? "changed" : "unchanged");
    break;
  }
  default:
    console.error(`unknown command: ${command ?? ""}`);
    process.exit(2);
}
