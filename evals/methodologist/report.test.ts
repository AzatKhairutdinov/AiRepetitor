// Offline check of the printed report, on the recorded answers of the current Methodologist.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadCases } from "./case.ts";
import { PRICE_UNKNOWN, type VariantRun, computeMetrics } from "./metrics.ts";
import { formatReport } from "./report.ts";

const cases = loadCases();
const recorded = (name: string) =>
  JSON.parse(
    readFileSync(path.join(import.meta.dirname, "recorded", `${name}.json`), "utf8"),
  ) as VariantRun;

describe("formatReport", () => {
  const today = recorded("today");
  const text = formatReport(today, computeMetrics(cases, today), "Qwen/Qwen3.5-397B-A17B");

  it("names the variant, the model and the number of Materials", () => {
    expect(text.split("\n")[0]).toBe(
      `Methodologist eval: today (Qwen/Qwen3.5-397B-A17B), ${cases.length} Materials`,
    );
  });

  it("gives recall and precision for each error kind and for all kinds", () => {
    expect(text).toMatch(/^kind\s+expected\s+found\s+recall\s+precision$/m);
    for (const kind of ["факт", "пропуск", "all kinds"]) expect(text).toContain(kind);
    expect(text).toMatch(/^all kinds\s+\d+\s+\d+\s+\d+%\s+\d+%$/m);
  });

  it("gives the false alarm rate", () => {
    expect(text).toMatch(/^False alarm rate: \d+% of the clean Materials$/m);
  });

  it("gives the price and the time of each Material, and the mean", () => {
    for (const c of cases) expect(text).toContain(c.id);
    expect(text).toMatch(/^digest-01-clean-indefinido\s+\$0\.0030\s+2\.0 s\s+5500$/m);
    expect(text).toContain("Mean for a Material: $0.0030, 2.0 s, 5500 tokens");
  });

  it("shows «price unknown» for a model with no price, never $0", () => {
    const unpriced = recorded("unpriced");
    const unknown = formatReport(unpriced, computeMetrics(cases, unpriced), "vendor/unlisted");
    expect(unknown).toContain(PRICE_UNKNOWN);
    expect(unknown).not.toContain("$0.0000");
  });
});
