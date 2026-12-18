// The Methodologist as a promptfoo provider, and the reading of what promptfoo returns. Each test of
// the eval names one case; the provider reviews it with the current Methodologist and answers with
// the findings and the calls as JSON, which `collectRun` turns back into the input of the metrics.
import type { ApiProvider } from "promptfoo";
import type { Playbook } from "../../apps/api/src/scopes/playbook/index.ts";
import type { MethodologistCase } from "./case.ts";
import { codeRepeats, reviewCase } from "./methodologist.ts";
import { type CaseResult, type VariantRun, isMatch } from "./metrics.ts";

/** The prompt of every test; the provider takes the case from the variable of the same name. */
export const PROMPT = "{{caseId}}";
const PROVIDER_PREFIX = "methodologist";

/**
 * The result with the repeats that the code check finds counted as findings. A finding of the model
 * for the same repeat is not counted twice. Every variant gets the same repeats, because the code
 * check runs before any of them.
 */
export function withCodeRepeats(
  c: MethodologistCase,
  result: CaseResult,
  playbook: Playbook,
): CaseResult {
  const repeats = codeRepeats(c, playbook);
  return {
    ...result,
    findings: [...repeats, ...result.findings.filter((f) => !repeats.some((r) => isMatch(f, r)))],
  };
}

export function methodologistProvider(
  cases: MethodologistCase[],
  apiKey: string,
  playbook: Playbook,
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
        const result = withCodeRepeats(c, await review(c, apiKey, playbook), playbook);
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
