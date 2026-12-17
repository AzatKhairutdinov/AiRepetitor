// The variants of the Methodologist that the eval compares with today's. Every variant is a setting of
// the eval: a model, or a wrapper over the base call. The pipeline does not know them.
import { CLEF_MODEL, JEV_MODEL, askClef, askJev, groundingReview } from "./decisions.ts";
import { type CallModel, reviewCase } from "./methodologist.ts";
import { SETTINGS_FILE, SETTING_NAMES, type VariantSettings } from "./settings.ts";
import { DECISION_KINDS, DEFAULT_THRESHOLD } from "./threshold.ts";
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
  /** The error kinds the variant can find; `all` for a variant of the Methodologist. */
  covers: readonly string[] | "all";
  /** The settings the variant needs besides the DeepInfra key. The command skips it when one is missing. */
  requires: readonly (keyof VariantSettings)[];
  /** The review of this variant, with the key of the operator and the settings of the other services. */
  review: (apiKey: string, callModel?: CallModel, settings?: VariantSettings) => Review;
}

/** A decision model covers some error kinds only; its metrics and its report block are over those. */
export const isDecisionModel = (v: Variant): v is Variant & { covers: readonly string[] } =>
  v.covers !== "all";

/** The setting of a decision model; it is there when `status` let the variant run. */
function setting(settings: VariantSettings | undefined, key: keyof VariantSettings): string {
  const value = settings?.[key];
  if (!value) throw new Error(`no setting ${SETTING_NAMES[key]}`);
  return value;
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
    covers: "all",
    requires: [],
    review: base(null),
  },
  {
    name: "deepseek-flash",
    description: "DeepSeek-V4.1-Flash, one call",
    model: "deepseek-ai/DeepSeek-V4.1-Flash",
    confirmed: true,
    source: "apps/api/src/scopes/economy/prices.ts",
    covers: "all",
    requires: [],
    review: base("deepseek-ai/DeepSeek-V4.1-Flash"),
  },
  {
    name: "qwen3.6-27b",
    description: "Qwen3.6-27B, one call",
    model: "Qwen/Qwen3.6-27B",
    confirmed: true,
    source:
      "DeepInfra catalog (models/list), checked 2026-12-17: Qwen/Qwen3.6-27B at $0.32 / $3.20",
    covers: "all",
    requires: [],
    review: base("Qwen/Qwen3.6-27B"),
  },
  {
    name: "vote-2",
    description: "two runs of today's Methodologist; a finding stays when both runs report it",
    model: null,
    confirmed: true,
    source: "wrapper over today",
    covers: "all",
    requires: [],
    review: (apiKey, callModel) => voting(base(null, VOTE_TEMPERATURE)(apiKey, callModel), 2),
  },
  {
    name: "vote-3",
    description: "three runs of today's Methodologist; a finding stays when two runs report it",
    model: null,
    confirmed: true,
    source: "wrapper over today",
    covers: "all",
    requires: [],
    review: (apiKey, callModel) => voting(base(null, VOTE_TEMPERATURE)(apiKey, callModel), 3),
  },
  {
    name: "verify",
    description: "today's Methodologist, then one check of each finding alone",
    model: null,
    confirmed: true,
    source: "wrapper over today",
    covers: "all",
    requires: [],
    review: (apiKey, callModel) =>
      verification(base(null)(apiKey, callModel), verifyClaim(apiKey, undefined, callModel)),
  },
  {
    name: "jev",
    description: "TypeSafe Jev asks, for each claim of the work, if its text confirms it",
    model: JEV_MODEL,
    confirmed: true,
    source:
      "Polymath task 8ebb4a0f-98bd-483f-8260-e50c07e4578c (pinned id and price, checked 2026-12-17); the endpoint is from the public TypeSafe pages, the first paid call confirms it",
    covers: DECISION_KINDS,
    requires: ["typesafeKey"],
    review: (_apiKey, _callModel, settings) => {
      const key = setting(settings, "typesafeKey");
      return groundingReview(
        (state, questions) => askJev(state, questions, key),
        DEFAULT_THRESHOLD,
      );
    },
  },
  {
    name: "clef-2",
    description: "Cloudflare Clef 2 asks, for each claim of the work, if its text confirms it",
    model: CLEF_MODEL,
    confirmed: true,
    source:
      "Polymath task 8ebb4a0f-98bd-483f-8260-e50c07e4578c (id and price, checked 2026-12-17); the endpoint is from the public Cloudflare pages, the first paid call confirms it",
    covers: DECISION_KINDS,
    requires: ["cloudflareAccountId", "cloudflareToken"],
    review: (_apiKey, _callModel, settings) => {
      const key = {
        accountId: setting(settings, "cloudflareAccountId"),
        apiToken: setting(settings, "cloudflareToken"),
      };
      return groundingReview(
        (state, questions) => askClef(state, questions, key),
        DEFAULT_THRESHOLD,
      );
    },
  },
];

/**
 * Why the command does not run a variant, or null when it does: «not confirmed» for a model id that no
 * source confirms, or one line that names each setting that is missing.
 */
export function status(v: Variant, settings: VariantSettings): string | null {
  if (!v.confirmed) return NOT_CONFIRMED;
  const missing = v.requires.filter((key) => !settings[key]).map((key) => SETTING_NAMES[key]);
  return missing.length === 0 ? null : `no key: set ${missing.join(" and ")} in ${SETTINGS_FILE}`;
}
