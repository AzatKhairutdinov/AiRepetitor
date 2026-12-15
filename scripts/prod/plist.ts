// A launchd agent file. By default it starts at login and starts again when the program stops.
// With `daily` it runs the program once a day at that time and does nothing in between.
// With `everySeconds` it runs the program at login and again after that many seconds.

export interface Agent {
  label: string;
  program: string[];
  env: Record<string, string>;
  /** Standard output and error both go here. */
  logPath: string;
  daily?: { hour: number; minute: number };
  /** Makes the agent a job: it runs the program again every so many seconds and is not kept alive. */
  everySeconds?: number;
}

function xml(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

export function buildPlist(agent: Agent): string {
  const program = agent.program.map((arg) => `    <string>${xml(arg)}</string>`).join("\n");
  const env = Object.entries(agent.env)
    .map(([key, value]) => `    <key>${xml(key)}</key><string>${xml(value)}</string>`)
    .join("\n");
  const restart = agent.everySeconds
    ? `<key>StartInterval</key><integer>${agent.everySeconds}</integer>`
    : "<key>KeepAlive</key><true/>";
  const run = agent.daily
    ? `  <key>StartCalendarInterval</key>
  <dict><key>Hour</key><integer>${agent.daily.hour}</integer><key>Minute</key><integer>${agent.daily.minute}</integer></dict>`
    : `  <key>RunAtLoad</key><true/>
  ${restart}
  <key>ThrottleInterval</key><integer>10</integer>`;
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
${run}
  <key>StandardOutPath</key><string>${xml(agent.logPath)}</string>
  <key>StandardErrorPath</key><string>${xml(agent.logPath)}</string>
</dict>
</plist>
`;
}
