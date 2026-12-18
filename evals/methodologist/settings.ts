// The keys of the eval. They come from the file of local settings of the API, the same one
// `mise run dev` reads, and never from a tracked file.

const KEY_NAME = "DEEPINFRA_API_KEY";
/** The names of the settings of the Jev and Clef 2 variants, in the file of local settings. */
const TYPESAFE_KEY_NAME = "TYPESAFE_API_KEY";
const CLOUDFLARE_ACCOUNT_ID_NAME = "CLOUDFLARE_ACCOUNT_ID";
const CLOUDFLARE_TOKEN_NAME = "CLOUDFLARE_API_TOKEN";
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

/** The settings of the Jev and Clef 2 variants; a setting that is empty or missing is null. */
export type VariantSettings = {
  typesafeKey: string | null;
  cloudflareAccountId: string | null;
  cloudflareToken: string | null;
};

/** The name of each setting in the file of local settings, for the line of a skipped variant. */
export const SETTING_NAMES: Readonly<Record<keyof VariantSettings, string>> = {
  typesafeKey: TYPESAFE_KEY_NAME,
  cloudflareAccountId: CLOUDFLARE_ACCOUNT_ID_NAME,
  cloudflareToken: CLOUDFLARE_TOKEN_NAME,
};

export function readVariantSettings(settings: string | null): VariantSettings {
  return {
    typesafeKey: readKey(settings, SETTING_NAMES.typesafeKey),
    cloudflareAccountId: readKey(settings, SETTING_NAMES.cloudflareAccountId),
    cloudflareToken: readKey(settings, SETTING_NAMES.cloudflareToken),
  };
}

const D1_FILE_NAME = "EVAL_D1_FILE";
/** Where `wrangler dev` keeps the local D1 file of the API, from the repository root. */
export const D1_DIRECTORY = "apps/api/.wrangler/state/v3/d1/miniflare-D1DatabaseObject";

/** The path of the local D1 file, as the file of local settings gives it; null when it names none. */
export const readD1File = (settings: string | null): string | null =>
  readKey(settings, D1_FILE_NAME);

/** The name of the setting of the D1 file, for the messages that tell the operator to set it. */
export const D1_FILE_SETTING = D1_FILE_NAME;
