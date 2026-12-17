// What a model call costs in the eval. The API knows the models it runs today (`costMicroUsd`); a
// candidate model is priced here, until it runs in the API. A price that nobody knows is `null`, never 0.
import { costMicroUsd } from "../../apps/api/src/scopes/economy/index.ts";

/** Dollars per million tokens. */
type TokenPrice = { input: number; output: number };

/**
 * Prices of candidate models, by model id as the provider names it. The operator adds a candidate
 * with the price of the DeepInfra catalog before the first run of it. Today the table is empty: no
 * candidate runs yet, and a made-up price would be worse than «price unknown».
 */
const CANDIDATE_PRICES: Readonly<Record<string, TokenPrice>> = {};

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
