// `mise run eval:methodologist`: runs the current Methodologist on every case of the reference set
// with promptfoo, then prints the metrics. It calls a paid model, so it is manual: `check` and CI never
// run it. Without a DeepInfra key it stops before any call.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { evaluate } from "promptfoo";
import { loadCases } from "./case.ts";
import { caseModel } from "./methodologist.ts";
import { computeMetrics } from "./metrics.ts";
import { PROMPT, collectRun, methodologistProvider } from "./provider.ts";
import { formatReport } from "./report.ts";
import { KEY_MISSING, SETTINGS_FILE, readKey } from "./settings.ts";

/** Calls at once. The provider answers slowly and the Methodologist reasons for a long time. */
const MAX_CONCURRENCY = 4;

const settings = path.join(import.meta.dirname, "../..", SETTINGS_FILE);
const apiKey = readKey(existsSync(settings) ? readFileSync(settings, "utf8") : null);
if (!apiKey) {
  console.error(KEY_MISSING);
  process.exit(1);
}

const cases = loadCases();
const record = await evaluate(
  {
    prompts: [PROMPT],
    providers: [methodologistProvider(cases, apiKey)],
    tests: cases.map((c) => ({ description: c.id, vars: { caseId: c.id } })),
  },
  // The provider calls the model itself, so promptfoo has no answer to cache.
  { cache: false, maxConcurrency: MAX_CONCURRENCY },
);
const summary = await record.toEvaluateSummary();

const { run, failed } = collectRun("today", cases, summary.results);
if (failed.length > 0) {
  console.error(
    "\nNo metrics: the Methodologist gave no answer for these Materials. Run the command again.",
  );
  for (const f of failed) console.error(`- ${f.caseId}: ${f.error}`);
  process.exit(1);
}
const models = new Set(cases.map((c) => caseModel(c, apiKey).model));
console.log(`\n${formatReport(run, computeMetrics(cases, run), [...models].join(", "))}`);
process.exit(0);
