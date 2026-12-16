// Team settings (the "setting" table): one key per row. A missing row means the default.
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { AsrProvider } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { setting } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";

export const ASR_PROVIDER_KEY = "asr_provider";
const DEFAULT_ASR_PROVIDER: AsrProvider = "whisper";

const ASR_PROVIDERS: readonly string[] = ["whisper", "tinyasr"] satisfies AsrProvider[];

/** The saved value as a provider; Whisper when none is saved or the value is not one we know. */
export function asrProviderOf(value: string | null | undefined): AsrProvider {
  return value && ASR_PROVIDERS.includes(value) ? (value as AsrProvider) : DEFAULT_ASR_PROVIDER;
}

export async function getAsrProvider(env: Env): Promise<AsrProvider> {
  const [row] = await drizzle(env.DB)
    .select({ value: setting.value })
    .from(setting)
    .where(eq(setting.key, ASR_PROVIDER_KEY));
  return asrProviderOf(row?.value);
}

export async function setAsrProvider(env: Env, provider: AsrProvider): Promise<void> {
  await drizzle(env.DB)
    .insert(setting)
    .values({ key: ASR_PROVIDER_KEY, value: provider })
    .onConflictDoUpdate({
      target: setting.key,
      set: { value: provider, updatedAt: new Date() },
    });
}
