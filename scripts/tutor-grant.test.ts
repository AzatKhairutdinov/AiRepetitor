import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";

const script = path.join(import.meta.dirname, "tutor-grant.sh");

/** Runs the command with a `pnpm` that keeps its arguments, and gives the SQL among them. */
function sqlOf(email: string) {
  const bin = mkdtempSync(path.join(tmpdir(), "tutor-grant-"));
  writeFileSync(path.join(bin, "pnpm"), `#!/bin/sh\nfor a; do last=$a; done\necho "$last" > sql\n`);
  chmodSync(path.join(bin, "pnpm"), 0o755);
  mkdirSync(path.join(bin, "apps/api"), { recursive: true });
  execFileSync("bash", [script, email], {
    cwd: bin,
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
    stdio: "pipe",
  });
  return readFileSync(path.join(bin, "apps/api/sql"), "utf8");
}

describe("the Tutor access command", () => {
  it("lets an e-mail in one time, in lower case", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("CREATE TABLE tutor_access (email TEXT PRIMARY KEY)");
    db.exec(sqlOf("Anna@Example.com"));
    db.exec(sqlOf("anna@example.com"));
    expect(db.prepare("SELECT email FROM tutor_access").all()).toEqual([
      { email: "anna@example.com" },
    ]);
  });

  it("refuses what is no e-mail", () => {
    expect(() => sqlOf("x'); DROP TABLE tutor_access; --")).toThrow(/not an email/);
  });
});
