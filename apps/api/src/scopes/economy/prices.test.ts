import { describe, expect, it, vi } from "vitest";
import { costMicroUsd, pictureCostMicroUsd, usageCostMicroUsd } from "./index.ts";

describe("costMicroUsd", () => {
  it("prices Qwen3.6-27B at $0.32 in and $3.20 out per million tokens", () => {
    expect(costMicroUsd("Qwen/Qwen3.6-27B", 1000, 500)).toBe(1920);
    const usage = { model: "Qwen/Qwen3.6-27B", inputTokens: 4000, outputTokens: 1500 };
    expect(usageCostMicroUsd(usage)).toBe(6080);
  });

  it("keeps the price of Qwen3.5-397B-A17B, so old Console rows keep their cost", () => {
    expect(costMicroUsd("Qwen/Qwen3.5-397B-A17B", 1000, 500)).toBe(1950);
  });

  it("prices each kind of token of GPT-6.2 Sol at its own price", () => {
    // Input $2, cached input $0.10, cache write $2.50 and output $10 per million tokens.
    expect(costMicroUsd("gpt-6.2-sol", 1000, 500)).toBe(7000);
    const cache = { cachedTokens: 600, cacheWriteTokens: 200 };
    expect(costMicroUsd("gpt-6.2-sol", 1000, 500, cache)).toBe(400 + 60 + 500 + 5000);
  });

  it("prices cached tokens as input where a model has no own price for them", () => {
    expect(costMicroUsd("Qwen/Qwen3.6-27B", 1000, 500, { cachedTokens: 600 })).toBe(1920);
  });

  it("costs 0 and warns for a model it does not know", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(costMicroUsd("vendor/unknown", 1000, 500)).toBe(0);
    expect(warn).toHaveBeenCalledWith("No token price for model", "vendor/unknown");
    warn.mockRestore();
  });
});

describe("pictureCostMicroUsd", () => {
  it("prices one picture of p-image-2 at $0.001", () => {
    expect(pictureCostMicroUsd("PrunaAI/p-image-2")).toBe(1000);
  });

  it("costs 0 and warns for a model it does not know", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(pictureCostMicroUsd("vendor/unknown")).toBe(0);
    expect(warn).toHaveBeenCalledWith("No picture price for model", "vendor/unknown");
    warn.mockRestore();
  });
});
