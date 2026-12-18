// Offline check of the variants: the config marks an id that no source confirms, a variant with a
// missing setting is skipped with one line, every variant counts all its calls, and every model has a
// price. A stand-in answers for the model.
import { describe, expect, it } from "vitest";
import { embeddedPlaybook } from "../../apps/api/src/scopes/playbook/index.ts";
import { loadCases } from "./case.ts";
import { priceMicroUsd } from "./prices.ts";
import { type VariantSettings, readVariantSettings } from "./settings.ts";
import { DECISION_KINDS } from "./threshold.ts";
import { NOT_CONFIRMED, VARIANTS, isDecisionModel, status } from "./variants.ts";

// The planted case: its Digest holds the quote of the stand-in finding, and its Sources the proof,
// so the quote check of the review keeps the finding.
const digestCase = loadCases().find((c) => c.id === "digest-02-invented-example")!;
// The Edition built into this code stands for the rules the eval reads from D1.
const playbook = embeddedPlaybook();
const named = (name: string) => VARIANTS.find((v) => v.name === name)!;

const ALL_SETTINGS: VariantSettings = {
  typesafeKey: "t",
  cloudflareAccountId: "acc",
  cloudflareToken: "tok",
};
const NO_SETTINGS = readVariantSettings(null);

/** A model that reports one finding for a review, and confirms every claim it is asked about. */
function standIn() {
  const asked: { model: string; temperature: unknown }[] = [];
  const callModel = async (
    model: { model: string },
    messages: { role: string; content: string }[],
    options: { temperature?: number },
  ) => {
    asked.push({ model: model.model, temperature: options.temperature });
    const check = messages[0]!.content.includes("Коллега нашёл");
    return {
      text: check
        ? '{"confirmed": true}'
        : '{"passed": false, "errors": [{"kind": "факт", "quote": "viajamos a Perú", "sourceQuote": "Ayer comí paella", "fix": "убрать"}]}',
      inputTokens: 1000,
      outputTokens: 200,
      reasoningTokens: 0,
    };
  };
  return { callModel, asked };
}

describe("the config", () => {
  it("gives each variant its own name", () => {
    expect(new Set(VARIANTS.map((v) => v.name)).size).toBe(VARIANTS.length);
  });

  it("holds today's Methodologist and DeepSeek-V4.1-Flash, and no separate Qwen3.6-27B", () => {
    expect(named("today").model).toBeNull();
    expect(named("deepseek-flash").model).toBe("deepseek-ai/DeepSeek-V4.1-Flash");
    expect(VARIANTS.filter((v) => v.model !== null && !isDecisionModel(v))).toHaveLength(1);
  });

  it("holds the decision models «jev» and «clef-2», pinned, after the other variants", () => {
    expect(VARIANTS.slice(-2).map((v) => v.name)).toEqual(["jev", "clef-2"]);
    expect(named("jev").model).toBe("jev-1.13.0");
    expect(named("clef-2").model).toBe("@cf/cloudflare/clef-2");
  });

  it("lets a decision model cover «факт» and «добавлено» only, and every other variant all kinds", () => {
    for (const v of VARIANTS) {
      if (v.name === "jev" || v.name === "clef-2") expect(v.covers).toEqual(DECISION_KINDS);
      else expect(v.covers, v.name).toBe("all");
    }
    expect(DECISION_KINDS).toEqual(["факт", "добавлено"]);
    expect(VARIANTS.filter(isDecisionModel).map((v) => v.name)).toEqual(["jev", "clef-2"]);
  });

  it("names the settings that a variant needs", () => {
    expect(named("jev").requires).toEqual(["typesafeKey"]);
    expect(named("clef-2").requires).toEqual(["cloudflareAccountId", "cloudflareToken"]);
    for (const v of VARIANTS.filter((x) => !isDecisionModel(x)))
      expect(v.requires, v.name).toEqual([]);
  });

  it("holds voting over 2 and 3 runs, and the check of single claims", () => {
    expect(VARIANTS.map((v) => v.name)).toEqual(
      expect.arrayContaining(["vote-2", "vote-3", "verify"]),
    );
  });

  it("marks a model id that no source confirms «not confirmed»; every id of the config is confirmed", () => {
    expect(status({ ...named("deepseek-flash"), confirmed: false }, ALL_SETTINGS)).toBe(
      NOT_CONFIRMED,
    );
    expect(NOT_CONFIRMED).toBe("not confirmed");
    expect(VARIANTS.filter((v) => status(v, ALL_SETTINGS) !== null).map((v) => v.name)).toEqual([]);
  });

  it("gives every variant a source", () => {
    for (const v of VARIANTS) expect(v.source.trim(), v.name).not.toBe("");
  });

  it("skips a variant with a missing setting, with one line that names the setting", () => {
    expect(status(named("jev"), NO_SETTINGS)).toBe(
      "no key: set TYPESAFE_API_KEY in apps/api/.dev.vars",
    );
    expect(status(named("jev"), { ...ALL_SETTINGS, typesafeKey: null })).toBe(
      "no key: set TYPESAFE_API_KEY in apps/api/.dev.vars",
    );
    expect(status(named("clef-2"), { ...ALL_SETTINGS, cloudflareToken: null })).toBe(
      "no key: set CLOUDFLARE_API_TOKEN in apps/api/.dev.vars",
    );
    expect(status(named("clef-2"), NO_SETTINGS)).toBe(
      "no key: set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN in apps/api/.dev.vars",
    );
  });

  it("skips only the variant with the missing setting: the others need no extra setting", () => {
    const skipped = VARIANTS.filter((v) => status(v, NO_SETTINGS) !== null).map((v) => v.name);
    expect(skipped).toEqual(["jev", "clef-2"]);
    const onlyJev = { ...NO_SETTINGS, typesafeKey: "t" };
    expect(VARIANTS.filter((v) => status(v, onlyJev) !== null).map((v) => v.name)).toEqual([
      "clef-2",
    ]);
  });

  it("prices every model, so that no variant shows a price of 0 for «price unknown»", () => {
    for (const v of VARIANTS.filter((x) => x.model !== null))
      expect(priceMicroUsd(v.model!, 1000, 1000), v.name).toBeGreaterThan(0);
  });
});

describe("a decision model review", () => {
  it("fails and names the setting when the settings are missing", () => {
    expect(() => named("jev").review("key-1", playbook)).toThrow("no setting TYPESAFE_API_KEY");
    expect(() => named("clef-2").review("key-1", playbook, undefined, NO_SETTINGS)).toThrow(
      "no setting CLOUDFLARE_ACCOUNT_ID",
    );
  });

  it("builds a review when the settings are there, and makes no call yet", () => {
    expect(typeof named("jev").review("key-1", playbook, undefined, ALL_SETTINGS)).toBe("function");
    expect(typeof named("clef-2").review("key-1", playbook, undefined, ALL_SETTINGS)).toBe(
      "function",
    );
  });
});

describe("a variant review", () => {
  const run = async (name: string) => {
    const { callModel, asked } = standIn();
    const result = await named(name).review("key-1", playbook, callModel as never)(digestCase);
    return { result, asked };
  };

  it("makes one call for the base review of today and of a model variant", async () => {
    const today = await run("today");
    expect(today.result.calls).toHaveLength(1);
    expect(today.asked).toEqual([{ model: "Qwen/Qwen3.6-27B", temperature: undefined }]);
    expect(today.result.findings).toEqual([{ kind: "факт", quote: "viajamos a Perú" }]);
    const flash = await run("deepseek-flash");
    expect(flash.asked.map((a) => a.model)).toEqual(["deepseek-ai/DeepSeek-V4.1-Flash"]);
  });

  it("counts all the calls of a vote, at a temperature above the real one", async () => {
    for (const [name, runs] of [
      ["vote-2", 2],
      ["vote-3", 3],
    ] as const) {
      const { result, asked } = await run(name);
      expect(result.calls, name).toHaveLength(runs);
      expect(
        asked.every((a) => a.temperature === 0.7),
        name,
      ).toBe(true);
      expect(result.findings, name).toEqual([{ kind: "факт", quote: "viajamos a Perú" }]);
    }
  });

  it("counts the review and the check of each finding", async () => {
    const { result } = await run("verify");
    expect(result.calls).toHaveLength(2);
    expect(result.findings).toHaveLength(1);
    // Both calls are on today's model, so the price is the sum of two.
    expect(result.calls.map((c) => c.costMicroUsd)).toEqual([960, 960]);
  });
});
