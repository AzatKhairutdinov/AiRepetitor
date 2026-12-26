// Prices of every model the Processing calls, in the API or in the worker.
import type { ModelUsage } from "../../../../../libs/contract/src/server/api.schemas.ts";

/**
 * Dollars per million tokens. Cached and written tokens of a model with no own price for them cost
 * the input price.
 */
interface TokenPrice {
  input: number;
  cachedInput?: number;
  cacheWrite?: number;
  output: number;
}

const TOKEN_PRICES: Readonly<Record<string, TokenPrice>> = {
  "deepseek-ai/DeepSeek-V4.1-Flash": { input: 0.2, output: 0.6 },
  "Qwen/Qwen3.5-397B-A17B": { input: 0.45, output: 3.0 },
  "Qwen/Qwen3.6-27B": { input: 0.32, output: 3.2 },
  "Qwen/Qwen3-VL-30B-A3B-Instruct": { input: 0.15, output: 0.6 },
  "gpt-6.2-sol": { input: 2, cachedInput: 0.1, cacheWrite: 2.5, output: 10 },
};

/** Dollars per picture: 0.25 megapixels in the mode `cost`. */
const PICTURE_PRICES: Readonly<Record<string, number>> = {
  "PrunaAI/p-image-2": 0.001,
};

/** Dollars per minute of audio. */
const MINUTE_PRICES: Readonly<Record<string, number>> = {
  "openai/whisper-large-v3-turbo": 0.0002,
  "openai/whisper-large-v3": 0.00045,
  // The engine runs inside the worker, so a minute costs nothing.
  tinyasr: 0,
};

export const tokenPrice = (model: string) => TOKEN_PRICES[model];

/**
 * Cost of one token-priced call in millionths of a dollar. Cached and written tokens are parts of
 * the input tokens. Unknown models cost 0 and are logged.
 */
export function costMicroUsd(
  model: string,
  inputTokens: number,
  outputTokens: number,
  cache: { cachedTokens?: number; cacheWriteTokens?: number } = {},
): number {
  const price = TOKEN_PRICES[model];
  if (!price) {
    console.warn("No token price for model", model);
    return 0;
  }
  const { cachedTokens = 0, cacheWriteTokens = 0 } = cache;
  // $ per million tokens × tokens = millionths of a dollar.
  return Math.round(
    price.input * (inputTokens - cachedTokens - cacheWriteTokens) +
      (price.cachedInput ?? price.input) * cachedTokens +
      (price.cacheWrite ?? price.input) * cacheWriteTokens +
      price.output * outputTokens,
  );
}

export const minutePrice = (model: string) => MINUTE_PRICES[model];

/** Cost of minutes of transcribed audio in millionths of a dollar. Unknown models cost 0 and are logged. */
export function audioCostMicroUsd(model: string, minutes: number): number {
  const price = MINUTE_PRICES[model];
  if (price === undefined) {
    console.warn("No minute price for model", model);
    return 0;
  }
  return Math.round(price * minutes * 1_000_000);
}

/** Cost of one picture in millionths of a dollar. Unknown models cost 0 and are logged. */
export function pictureCostMicroUsd(model: string): number {
  const price = PICTURE_PRICES[model];
  if (price === undefined) {
    console.warn("No picture price for model", model);
    return 0;
  }
  return Math.round(price * 1_000_000);
}

/** What the worker reported spending on one model of one job, in millionths of a dollar. */
export function usageCostMicroUsd(u: ModelUsage): number {
  const tokens =
    u.inputTokens || u.outputTokens
      ? costMicroUsd(u.model, u.inputTokens ?? 0, u.outputTokens ?? 0)
      : 0;
  const audio = u.audioMinutes ? audioCostMicroUsd(u.model, u.audioMinutes) : 0;
  return tokens + audio;
}
