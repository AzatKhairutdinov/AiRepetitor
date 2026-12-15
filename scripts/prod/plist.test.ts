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

  it("runs once a day at the given time and does not restart when it ends", () => {
    const plist = buildPlist({ ...agent, daily: { hour: 3, minute: 15 } });
    expect(plist).toContain(
      "<key>StartCalendarInterval</key>\n  <dict><key>Hour</key><integer>3</integer><key>Minute</key><integer>15</integer></dict>",
    );
    expect(plist).not.toContain("KeepAlive");
    expect(plist).not.toContain("RunAtLoad");
  });

  it("keeps a service alive and does not run it on a timer", () => {
    const plist = buildPlist(agent);
    expect(plist).toContain("<key>KeepAlive</key><true/>");
    expect(plist).not.toContain("StartInterval");
  });

  it("runs a job on a timer and does not keep it alive", () => {
    const plist = buildPlist({ ...agent, everySeconds: 300 });
    expect(plist).toContain("<key>StartInterval</key><integer>300</integer>");
    expect(plist).toContain("<key>RunAtLoad</key><true/>");
    expect(plist).not.toContain("KeepAlive");
  });
});
