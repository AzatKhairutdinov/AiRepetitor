// Offline check of the variants: the config marks an id that no source confirms, every variant
// counts all its calls, and every model has a price. A stand-in answers for the model.
import { describe, expect, it } from "vitest";
import { loadCases } from "./case.ts";
import { priceMicroUsd } from "./prices.ts";
import { NOT_CONFIRMED, VARIANTS, status } from "./variants.ts";

const digestCase = loadCases().find((c) => c.type === "digest")!;
const named = (name: string) => VARIANTS.find((v) => v.name === name)!;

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
        : '{"passed": false, "errors": [{"kind": "факт", "quote": "viajamos a Perú", "fix": "убрать"}]}',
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

  it("holds today's Methodologist, DeepSeek-V4.1-Flash and one more candidate model", () => {
    expect(named("today").model).toBeNull();
    expect(named("deepseek-flash").model).toBe("deepseek-ai/DeepSeek-V4.1-Flash");
    expect(VARIANTS.filter((v) => v.model !== null)).toHaveLength(2);
  });

  it("holds voting over 2 and 3 runs, and the check of single claims", () => {
    expect(VARIANTS.map((v) => v.name)).toEqual(
      expect.arrayContaining(["vote-2", "vote-3", "verify"]),
    );
  });

  it("marks a model id that no source confirms «not confirmed»; every id of the config is confirmed", () => {
    // The operator confirmed qwen3.6-27b in the DeepInfra catalog on 2026-12-17.
    expect(status({ ...named("qwen3.6-27b"), confirmed: false })).toBe(NOT_CONFIRMED);
    expect(NOT_CONFIRMED).toBe("not confirmed");
    expect(VARIANTS.filter((v) => status(v) !== null).map((v) => v.name)).toEqual([]);
    for (const v of VARIANTS) expect(v.source.trim(), v.name).not.toBe("");
  });

  it("prices every model, so that no variant shows a price of 0 for «price unknown»", () => {
    for (const v of VARIANTS.filter((x) => x.model !== null))
      expect(priceMicroUsd(v.model!, 1000, 1000), v.name).toBeGreaterThan(0);
  });
});

describe("a variant review", () => {
  const run = async (name: string) => {
    const { callModel, asked } = standIn();
    const result = await named(name).review("key-1", callModel as never)(digestCase);
    return { result, asked };
  };

  it("makes one call for the base review of today and of a model variant", async () => {
    const today = await run("today");
    expect(today.result.calls).toHaveLength(1);
    expect(today.asked).toEqual([{ model: "Qwen/Qwen3.5-397B-A17B", temperature: undefined }]);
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
    expect(result.calls.map((c) => c.costMicroUsd)).toEqual([1050, 1050]);
  });
});
