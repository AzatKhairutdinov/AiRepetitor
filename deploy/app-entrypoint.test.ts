import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const entrypoint = join(import.meta.dirname, "app-entrypoint.sh");

const secrets = {
  BETTER_AUTH_SECRET: "secret-1",
  BETTER_AUTH_URL: "http://localhost:8080",
  WORKER_TOKEN: "token-1",
};

/** A folder with an API folder, a data folder and a fake `wrangler` that records its calls. */
function setup() {
  const root = mkdtempSync(join(tmpdir(), "entrypoint-"));
  const api = join(root, "api");
  const data = join(root, "data");
  const calls = join(root, "calls.log");
  const wrangler = join(root, "wrangler");
  mkdirSync(api);
  mkdirSync(data);
  writeFileSync(wrangler, `#!/usr/bin/env bash\necho "$PWD $*" >>"${calls}"\n`);
  chmodSync(wrangler, 0o755);
  return { api, data, calls, wrangler };
}

function run(env: Record<string, string>, folders: ReturnType<typeof setup>) {
  return spawnSync("bash", [entrypoint], {
    encoding: "utf8",
    env: {
      PATH: process.env.PATH,
      APP_API_DIR: folders.api,
      DATA_DIR: folders.data,
      WRANGLER_BIN: folders.wrangler,
      ...env,
    },
  });
}

describe("app-entrypoint.sh", () => {
  it("names the missing secrets and starts nothing", () => {
    const folders = setup();
    const result = run({ BETTER_AUTH_SECRET: "secret-1" }, folders);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("BETTER_AUTH_URL WORKER_TOKEN");
    expect(() => readFileSync(folders.calls)).toThrow();
  });

  it("writes the secrets of the environment to .dev.vars, readable by the owner only", () => {
    const folders = setup();
    const result = run({ ...secrets, DEEPINFRA_API_KEY: "key-1" }, folders);
    expect(result.status).toBe(0);
    const file = join(folders.api, ".dev.vars");
    expect(readFileSync(file, "utf8")).toBe(
      "BETTER_AUTH_SECRET=secret-1\nBETTER_AUTH_URL=http://localhost:8080\nWORKER_TOKEN=token-1\nDEEPINFRA_API_KEY=key-1\n",
    );
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it("updates the database before it serves, both in the data folder", () => {
    const folders = setup();
    const result = run(secrets, folders);
    expect(result.status).toBe(0);
    const lines = readFileSync(folders.calls, "utf8").trim().split("\n");
    expect(lines).toEqual([
      `${folders.api} d1 migrations apply DB --local --persist-to ${folders.data} --config wrangler.prod.toml`,
      `${folders.api} dev --config wrangler.prod.toml --local --ip 0.0.0.0 --port 8080 --persist-to ${folders.data}`,
    ]);
  });

  it("leaves old data in the data folder as it is", () => {
    const folders = setup();
    const old = join(folders.data, "v3", "d1", "old.sqlite");
    mkdirSync(join(folders.data, "v3", "d1"), { recursive: true });
    writeFileSync(old, "old data");
    expect(run(secrets, folders).status).toBe(0);
    expect(readFileSync(old, "utf8")).toBe("old data");
  });
});
