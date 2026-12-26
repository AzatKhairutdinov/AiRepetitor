// The key of an eval. It comes from the file of local settings of the API, the same one
// `mise run dev` reads, and never from a tracked file.

const KEY_NAME = "DEEPINFRA_API_KEY";
/** The file of local settings of the API, from the repository root. */
export const SETTINGS_FILE = "apps/api/.dev.vars";

export const KEY_MISSING = `The eval needs a DeepInfra key. Set ${KEY_NAME}=<your key> in ${SETTINGS_FILE} (mise run dev:setup creates the file), then run the command again.`;

/** The value of a setting in the text of the settings file; null when it is not there or is empty. */
export function readKey(settings: string | null, name: string = KEY_NAME): string | null {
  let key: string | null = null;
  for (const line of (settings ?? "").split(/\r?\n/)) {
    const match = new RegExp(`^\\s*${name}\\s*=(.*)$`).exec(line);
    if (!match) continue;
    // The last line wins, as in a dotenv file. Matching quotes around the value are not part of it.
    const value = match[1]!.trim().replace(/^(["'])(.*)\1$/, "$2");
    key = value === "" ? null : value;
  }
  return key;
}
