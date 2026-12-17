// The Methodologist as a promptfoo provider, and the reading of what promptfoo returns. Each test of
// the eval names one case; the provider reviews it with the current Methodologist and answers with
// the findings and the calls as JSON, which `collectRun` turns back into the input of the metrics.
import type { ApiProvider } from "promptfoo";
import type { MethodologistCase } from "./case.ts";
import { reviewCase } from "./methodologist.ts";
import type { CaseResult, VariantRun } from "./metrics.ts";

/** The prompt of every test; the provider takes the case from the variable of the same name. */
export const PROMPT = "{{caseId}}";
const PROVIDER_PREFIX = "methodologist";

export function methodologistProvider(
  cases: MethodologistCase[],
  apiKey: string,
  review: typeof reviewCase = reviewCase,
  name = "today",
): ApiProvider {
  const byId = new Map(cases.map((c) => [c.id, c]));
  return {
    id: () => `${PROVIDER_PREFIX}-${name}`,
    async callApi(_prompt, context) {
      const caseId: unknown = context?.vars.caseId;
      const c = typeof caseId === "string" ? byId.get(caseId) : undefined;
      if (!c) return { error: `unknown case ${String(caseId)}` };
      try {
        const result = await review(c, apiKey);
        // A variant with several calls (a vote, a check) counts all of them.
        const prompt = result.calls.reduce((n, call) => n + call.inputTokens, 0);
        const completion = result.calls.reduce((n, call) => n + call.outputTokens, 0);
        const prices = result.calls.map((call) => call.costMicroUsd);
        return {
          output: JSON.stringify(result),
          tokenUsage: { prompt, completion, total: prompt + completion },
          // Dollars, as promptfoo wants them; left out when one call has no price.
          ...(prices.includes(null)
            ? {}
            : { cost: (prices as number[]).reduce((n, p) => n + p, 0) / 1_000_000 }),
        };
      } catch (error) {
        return { error: error instanceof Error ? error.message : String(error) };
      }
    },
  };
}

/** The part of a promptfoo result that `collectRun` reads. */
interface Row {
  vars: Record<string, unknown>;
  response?: { output?: unknown; error?: string };
  error?: string | null;
}

interface CollectedRun {
  run: VariantRun;
  /** Cases with no usable answer. A run with a gap would flatter the variant, so it gets no metrics. */
  failed: { caseId: string; error: string }[];
}

function readOutput(row: Row): CaseResult {
  const output = row.response?.output;
  const result = (typeof output === "string" ? JSON.parse(output) : output) as
    | CaseResult
    | undefined;
  if (!result || !Array.isArray(result.findings) || !Array.isArray(result.calls))
    throw new Error("the answer holds no findings and calls");
  return result;
}

export function collectRun(name: string, cases: MethodologistCase[], rows: Row[]): CollectedRun {
  const results = new Map<string, CaseResult>();
  const failed = new Map<string, string>();
  for (const row of rows) {
    const caseId = String(row.vars.caseId);
    try {
      const error = row.error ?? row.response?.error;
      if (error) throw new Error(error);
      results.set(caseId, readOutput(row));
    } catch (error) {
      failed.set(caseId, error instanceof Error ? error.message : String(error));
    }
  }
  for (const c of cases) if (!results.has(c.id) && !failed.has(c.id)) failed.set(c.id, "no answer");
  return {
    run: { name, results: cases.flatMap((c) => results.get(c.id) ?? []) },
    failed: [...failed].map(([caseId, error]) => ({ caseId, error })),
  };
}
