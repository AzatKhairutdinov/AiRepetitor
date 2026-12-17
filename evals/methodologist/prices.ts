// What a model call costs in the eval. The API knows the models it runs today (`costMicroUsd`); a
// candidate model is priced here, until it runs in the API. A price that nobody knows is `null`, never 0.
import { costMicroUsd } from "../../apps/api/src/scopes/economy/index.ts";

/**
 * Dollars per million tokens, with where the price comes from and the date it was checked. An output
 * price of 0 is a known price: the model charges nothing for output.
 */
type TokenPrice = { input: number; output: number; source: string };

/**
 * Prices of candidate models, by model id as the provider names it. The operator checks a price in
 * the DeepInfra catalog before the first run of the candidate. A model that no table knows shows
 * «price unknown»; a made-up price would be worse. DeepSeek-V4.1-Flash is not here: the API prices it.
 */
const CANDIDATE_PRICES: Readonly<Record<string, TokenPrice>> = {
  "Qwen/Qwen3.6-27B": {
    input: 0.32,
    output: 3.2,
    source: "DeepInfra catalog (models/list), checked 2026-12-17",
  },
  // The two prices below are as the task of the request gave them; no vendor price page was read.
  "jev-1.13.0": {
    input: 0.042,
    output: 0,
    source: "Polymath task 8ebb4a0f-98bd-483f-8260-e50c07e4578c, checked 2026-12-17",
  },
  "@cf/cloudflare/clef-2": {
    input: 0.24,
    output: 0,
    source: "Polymath task 8ebb4a0f-98bd-483f-8260-e50c07e4578c, checked 2026-12-17",
  },
};

/**
 * The cost of one call in millionths of a dollar; null when no table knows the model.
 * The candidate table goes first. `costMicroUsd` answers 0 for a model it does not know, and no
 * call is free, so a 0 from it means «price unknown».
 */
export function priceMicroUsd(
  model: string,
  inputTokens: number,
  outputTokens: number,
  candidates: Readonly<Record<string, TokenPrice>> = CANDIDATE_PRICES,
): number | null {
  const candidate = candidates[model];
  if (candidate) return Math.round(candidate.input * inputTokens + candidate.output * outputTokens);
  const cost = costMicroUsd(model, inputTokens, outputTokens);
  return cost === 0 ? null : cost;
}
