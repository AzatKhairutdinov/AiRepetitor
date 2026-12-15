// A launchd agent file that starts at login and starts again when the program stops.

export interface Agent {
  label: string;
  program: string[];
  env: Record<string, string>;
  /** Standard output and error both go here. */
  logPath: string;
}

function xml(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

export function buildPlist(agent: Agent): string {
  const program = agent.program.map((arg) => `    <string>${xml(arg)}</string>`).join("\n");
  const env = Object.entries(agent.env)
    .map(([key, value]) => `    <key>${xml(key)}</key><string>${xml(value)}</string>`)
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${xml(agent.label)}</string>
  <key>ProgramArguments</key>
  <array>
${program}
  </array>
  <key>EnvironmentVariables</key>
  <dict>
${env}
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>${xml(agent.logPath)}</string>
  <key>StandardErrorPath</key><string>${xml(agent.logPath)}</string>
</dict>
</plist>
`;
}
