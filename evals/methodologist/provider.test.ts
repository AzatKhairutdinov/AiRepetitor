// Offline check of the promptfoo provider and of the reading of its results: no model, no key.
import { describe, expect, it } from "vitest";
import { type MethodologistCase, loadCases } from "./case.ts";
import type { CaseResult } from "./metrics.ts";
import { collectRun, methodologistProvider } from "./provider.ts";

const cases = loadCases().slice(0, 3) as MethodologistCase[];
const result = (caseId: string): CaseResult => ({
  caseId,
  findings: [{ kind: "факт", quote: "q" }],
  calls: [{ inputTokens: 10, outputTokens: 5, ms: 20, costMicroUsd: 7 }],
});
const context = (caseId: unknown) =>
  ({ vars: { caseId }, prompt: { raw: "", label: "" } }) as Parameters<
    ReturnType<typeof methodologistProvider>["callApi"]
  >[1];

describe("methodologistProvider", () => {
  const provider = methodologistProvider(cases, "key-1", async (c) => result(c.id));

  it("reviews the case that the test names and answers with its result as JSON", async () => {
    const response = await provider.callApi("", context(cases[1]!.id));
    expect(JSON.parse(response.output as string)).toEqual(result(cases[1]!.id));
    expect(response.tokenUsage).toEqual({ prompt: 10, completion: 5, total: 15 });
    expect(response.cost).toBeCloseTo(0.000007);
  });

  it("leaves the cost out when the model has no price", async () => {
    const unpriced = methodologistProvider(cases, "k", async (c) => ({
      ...result(c.id),
      calls: [{ inputTokens: 1, outputTokens: 1, ms: 1, costMicroUsd: null }],
    }));
    expect(await unpriced.callApi("", context(cases[0]!.id))).not.toHaveProperty("cost");
  });

  it("counts the tokens and the price of every call of a variant with several calls", async () => {
    const several = methodologistProvider(cases, "k", async (c) => ({
      ...result(c.id),
      calls: [
        { inputTokens: 10, outputTokens: 5, ms: 20, costMicroUsd: 7 },
        { inputTokens: 30, outputTokens: 15, ms: 40, costMicroUsd: 13 },
      ],
    }));
    const response = await several.callApi("", context(cases[0]!.id));
    expect(response.tokenUsage).toEqual({ prompt: 40, completion: 20, total: 60 });
    expect(response.cost).toBeCloseTo(0.00002);
  });

  it("leaves the cost out when one of several calls has no price", async () => {
    const partly = methodologistProvider(cases, "k", async (c) => ({
      ...result(c.id),
      calls: [
        { inputTokens: 1, outputTokens: 1, ms: 1, costMicroUsd: 7 },
        { inputTokens: 1, outputTokens: 1, ms: 1, costMicroUsd: null },
      ],
    }));
    expect(await partly.callApi("", context(cases[0]!.id))).not.toHaveProperty("cost");
  });

  it("is named after its variant", () => {
    expect(provider.id()).toBe("methodologist-today");
    expect(methodologistProvider(cases, "k", async (c) => result(c.id), "vote-2").id()).toBe(
      "methodologist-vote-2",
    );
  });

  it("answers an error for an unknown case and for a failed review", async () => {
    expect(await provider.callApi("", context("nope"))).toEqual({ error: "unknown case nope" });
    const failing = methodologistProvider(cases, "k", async () => {
      throw new Error("Qwen: HTTP 500");
    });
    expect(await failing.callApi("", context(cases[0]!.id))).toEqual({ error: "Qwen: HTTP 500" });
  });
});

describe("collectRun", () => {
  const row = (caseId: string) => ({
    vars: { caseId },
    response: { output: JSON.stringify(result(caseId)) },
  });

  it("builds the run of the metrics, in the order of the cases", () => {
    const { run, failed } = collectRun(
      "today",
      cases,
      [...cases].reverse().map((c) => row(c.id)),
    );
    expect(failed).toEqual([]);
    expect(run.name).toBe("today");
    expect(run.results.map((r) => r.caseId)).toEqual(cases.map((c) => c.id));
  });

  it("lists the cases without an answer: an error, a bad answer, a missing row", () => {
    const [a, b, c] = cases as [MethodologistCase, MethodologistCase, MethodologistCase];
    const { run, failed } = collectRun("today", cases, [
      { vars: { caseId: a.id }, error: "Qwen: HTTP 500", response: { error: "Qwen: HTTP 500" } },
      { vars: { caseId: b.id }, response: { output: "not json" } },
    ]);
    expect(run.results).toEqual([]);
    expect(failed.map((f) => f.caseId)).toEqual([a.id, b.id, c.id]);
    expect(failed[0]!.error).toBe("Qwen: HTTP 500");
    expect(failed[2]!.error).toBe("no answer");
  });
});
