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
    const table = { "vendor/candidate": { input: 1, output: 2, source: "test" } };
    expect(priceMicroUsd("vendor/candidate", 1000, 500, table)).toBe(2000);
    expect(
      priceMicroUsd("Qwen/Qwen3.5-397B-A17B", 4000, 1500, {
        "Qwen/Qwen3.5-397B-A17B": table["vendor/candidate"]!,
      }),
    ).toBe(7000);
  });

  it("prices Jev and Clef 2 by their input tokens, with no charge for output", () => {
    // $0.042 and $0.24 per million input tokens, in millionths of a dollar.
    expect(priceMicroUsd("jev-1.13.0", 1_000_000, 5000)).toBe(42_000);
    expect(priceMicroUsd("@cf/cloudflare/clef-2", 1_000_000, 5000)).toBe(240_000);
  });

  it("treats an output price of 0 as a known price, not as «price unknown»", () => {
    const table = { "vendor/free-output": { input: 0, output: 0, source: "test" } };
    expect(priceMicroUsd("vendor/free-output", 1000, 1000, table)).toBe(0);
  });

  it("says «price unknown» for a model that no table knows, never 0", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const price = priceMicroUsd("vendor/unlisted", 4000, 1500);
    warn.mockRestore();
    expect(price).toBeNull();
    expect(formatPrice(price)).toBe(PRICE_UNKNOWN);
  });
});
