import { describe, expect, it } from "vitest";
import { buildPlist } from "./plist.ts";

const agent = {
  label: "io.airepetitor.prod.api",
  program: ["/bin/bash", "/Users/me/AiRepetitor & co/run-api.sh"],
  env: { MISE: "/opt/homebrew/bin/mise" },
  logPath: "/Users/me/Library/Logs/AiRepetitor/api.log",
};

describe("buildPlist", () => {
  it("starts at login and starts again when the program stops", () => {
    const plist = buildPlist(agent);
    expect(plist).toContain("<key>RunAtLoad</key><true/>");
    expect(plist).toContain("<key>KeepAlive</key><true/>");
    expect(plist).toContain("<key>Label</key><string>io.airepetitor.prod.api</string>");
  });

  it("logs standard output and error to the log file", () => {
    const plist = buildPlist(agent);
    expect(plist).toContain(`<key>StandardOutPath</key><string>${agent.logPath}</string>`);
    expect(plist).toContain(`<key>StandardErrorPath</key><string>${agent.logPath}</string>`);
  });

  it("passes the program, the environment and escapes XML", () => {
    const plist = buildPlist(agent);
    expect(plist).toContain("<string>/Users/me/AiRepetitor &amp; co/run-api.sh</string>");
    expect(plist).toContain("<key>MISE</key><string>/opt/homebrew/bin/mise</string>");
  });
});
