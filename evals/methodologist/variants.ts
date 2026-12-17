// The variants of the Methodologist that the eval compares with today's. Every variant is a setting of
// the eval: a model, or a wrapper over the base call. The pipeline does not know them.
import { type CallModel, reviewCase } from "./methodologist.ts";
import { type Review, verification, verifyClaim, voting } from "./wrappers.ts";

/** What the config says of a model id that no source confirms. */
export const NOT_CONFIRMED = "not confirmed";

/**
 * Temperature of the runs of a vote. The real Methodologist asks at 0.2, and runs at that
 * temperature agree too often for a vote to mean anything.
 */
const VOTE_TEMPERATURE = 0.7;

export interface Variant {
  name: string;
  description: string;
  /** The model id of the variant; null for the model of today's Methodologist. */
  model: string | null;
  /** False for a model id that no source confirms. The command does not run it until the operator confirms the id. */
  confirmed: boolean;
  /** Where the id and its price come from, or what is missing. */
  source: string;
  /** The review of this variant, with the key of the operator. */
  review: (apiKey: string, callModel?: CallModel) => Review;
}

/** The base call of the Methodologist, on a model and at a temperature. */
const base =
  (model: string | null, temperature?: number) =>
  (apiKey: string, callModel?: CallModel) =>
  (c: Parameters<Review>[0]) =>
    reviewCase(c, apiKey, callModel, {
      ...(model ? { model } : {}),
      ...(temperature === undefined ? {} : { temperature }),
    });

/**
 * The model id that today's Methodologist uses is not repeated here: `variantModel` takes it from the
 * roles of the API. A candidate model has an id, a price in `prices.ts` and a source of the id. The
 * operator confirms an id in the DeepInfra catalog, then sets `confirmed` to true.
 */
export const VARIANTS: readonly Variant[] = [
  {
    name: "today",
    description: "the current Methodologist, one call",
    model: null,
    confirmed: true,
    source: "apps/api/src/shared/models/roles.ts",
    review: base(null),
  },
  {
    name: "deepseek-flash",
    description: "DeepSeek-V4.1-Flash, one call",
    model: "deepseek-ai/DeepSeek-V4.1-Flash",
    confirmed: true,
    source: "apps/api/src/scopes/economy/prices.ts",
    review: base("deepseek-ai/DeepSeek-V4.1-Flash"),
  },
  {
    name: "qwen3.6-27b",
    description: "Qwen3.6-27B, one call",
    model: "Qwen/Qwen3.6-27B",
    confirmed: false,
    source:
      "docs/research/model-selection.md names Qwen3.6-27B on DeepInfra at $0.32 / $3.20; the catalog id is not checked",
    review: base("Qwen/Qwen3.6-27B"),
  },
  {
    name: "vote-2",
    description: "two runs of today's Methodologist; a finding stays when both runs report it",
    model: null,
    confirmed: true,
    source: "wrapper over today",
    review: (apiKey, callModel) => voting(base(null, VOTE_TEMPERATURE)(apiKey, callModel), 2),
  },
  {
    name: "vote-3",
    description: "three runs of today's Methodologist; a finding stays when two runs report it",
    model: null,
    confirmed: true,
    source: "wrapper over today",
    review: (apiKey, callModel) => voting(base(null, VOTE_TEMPERATURE)(apiKey, callModel), 3),
  },
  {
    name: "verify",
    description: "today's Methodologist, then one check of each finding alone",
    model: null,
    confirmed: true,
    source: "wrapper over today",
    review: (apiKey, callModel) =>
      verification(base(null)(apiKey, callModel), verifyClaim(apiKey, undefined, callModel)),
  },
];

/** «not confirmed» for a variant whose model id no source confirms; null otherwise. */
export const status = (v: Variant): string | null => (v.confirmed ? null : NOT_CONFIRMED);
