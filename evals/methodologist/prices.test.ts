// Offline check of the price table: no model, no key.
import { describe, expect, it, vi } from "vitest";
import { PRICE_UNKNOWN, formatPrice } from "./metrics.ts";
import { priceMicroUsd } from "./prices.ts";

describe("priceMicroUsd", () => {
  it("prices the model that runs today by the prices of the API", () => {
    // $0.45 per million tokens in, $3.00 out.
    expect(priceMicroUsd("Qwen/Qwen3.5-397B-A17B", 4000, 1500)).toBe(6300);
  });

  it("prices a candidate by its own table, ahead of the API", () => {
    const table = { "vendor/candidate": { input: 1, output: 2 } };
    expect(priceMicroUsd("vendor/candidate", 1000, 500, table)).toBe(2000);
    expect(
      priceMicroUsd("Qwen/Qwen3.5-397B-A17B", 4000, 1500, {
        "Qwen/Qwen3.5-397B-A17B": table["vendor/candidate"]!,
      }),
    ).toBe(7000);
  });

  it("says «price unknown» for a model that no table knows, never 0", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const price = priceMicroUsd("vendor/unlisted", 4000, 1500);
    warn.mockRestore();
    expect(price).toBeNull();
    expect(formatPrice(price)).toBe(PRICE_UNKNOWN);
  });
});
