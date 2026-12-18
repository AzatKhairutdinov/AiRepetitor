// `mise run eval:methodologist`: runs the current Methodologist and its variants on every case of the
// reference set with promptfoo, then prints the metrics, the two recommendations, the stop rules and
// the pairwise comparison. It also saves the findings of each case to a file. It calls a paid model,
// so it is manual: `check` and CI never run it. Without a DeepInfra key it stops before any call. A
// model id that no source confirms, and a variant with a missing setting, are not run. The decision
// models (Jev, Clef 2) get a block of their own after the variants side by side and stay out of the
// frontier and the limits.
//
// The rules come from the database (ADR 0022): `--revision <N>` names a revision of the text
// standards, `--edition <hash>` an older Edition, and the current revision is the default. Without a
// D1 file the command stops, and without a key it stops too; both leave the line «не прогнано» in the
// report of the rules. The report of the rules holds one line for each Edition that was run.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { evaluate } from "promptfoo";
import { type MethodologistCase, chainVersionCase, loadCases, loadChains } from "./case.ts";
import { D1_MISSING, describeChoice, locateDatabase, parseChoice, readRules } from "./edition.ts";
import { caseModel } from "./methodologist.ts";
import { type VariantRun, analyze, computeMetrics } from "./metrics.ts";
import { PROMPT, collectRun, methodologistProvider } from "./provider.ts";
import {
  FINDINGS_FILE,
  findingsFile,
  formatComparison,
  formatDecisionModel,
  formatPairwise,
  formatReport,
  formatStopRules,
  formatThreshold,
} from "./report.ts";
import { IMPORTANCE_THRESHOLD, metricsAtThreshold, pairwiseMetrics } from "./scoring.ts";
import { RULES_FILE, addEntry, countRules, formatRulesReport, readRulesFile } from "./rules.ts";
import {
  KEY_MISSING,
  SETTINGS_FILE,
  readD1File,
  readKey,
  readVariantSettings,
} from "./settings.ts";
import { decisionResult } from "./threshold.ts";
import { type Variant, VARIANTS, isDecisionModel, status } from "./variants.ts";
import { comparePairs } from "./wrappers.ts";

/** Calls at once. The provider answers slowly and the Methodologist reasons for a long time. */
const MAX_CONCURRENCY = 4;

const root = path.join(import.meta.dirname, "../..");
const settings = path.join(root, SETTINGS_FILE);
const settingsText = existsSync(settings) ? readFileSync(settings, "utf8") : null;
const rulesPath = path.join(root, RULES_FILE);

let choice: ReturnType<typeof parseChoice>;
try {
  choice = parseChoice(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
const choiceName = describeChoice(choice);

/** Saves a line of the report of the rules and prints the report with it. */
function saveRulesEntry(entry: Parameters<typeof addEntry>[1]) {
  const file = addEntry(
    readRulesFile(existsSync(rulesPath) ? readFileSync(rulesPath, "utf8") : null),
    entry,
  );
  mkdirSync(path.dirname(rulesPath), { recursive: true });
  writeFileSync(rulesPath, `${JSON.stringify(file, null, 2)}\n`);
  return formatRulesReport(file);
}

// Both things the run needs are checked before any call; what is missing goes into the report.
const database = locateDatabase(root, readD1File(settingsText));
const found = readKey(settingsText);
const missing = [
  ...(typeof database === "string" ? [D1_MISSING(database)] : []),
  ...(found ? [] : [KEY_MISSING]),
];
if (typeof database === "string" || !found) {
  for (const message of missing) console.error(message);
  console.error(
    `\n${saveRulesEntry({ status: "not run", choice: choiceName, reason: missing.join(" ") })}`,
  );
  process.exit(1);
}
const apiKey: string = found;
const variantSettings = readVariantSettings(settingsText);

let rules: Awaited<ReturnType<typeof readRules>>;
try {
  rules = await readRules(database.file, choice);
} catch (error) {
  const reason = error instanceof Error ? error.message : String(error);
  console.error(reason);
  console.error(`\n${saveRulesEntry({ status: "not run", choice: choiceName, reason })}`);
  process.exit(1);
}
const { playbook } = rules;
console.log(`Rules: ${choiceName}; revision ${rules.revision ?? "none"}; Edition ${rules.edition}`);

/** One variant on a list of cases: promptfoo runs the provider, `collectRun` reads what it returns. */
async function runVariant(variant: Variant, onCases: MethodologistCase[], name = variant.name) {
  const review = variant.review(apiKey, playbook, undefined, variantSettings);
  const record = await evaluate(
    {
      prompts: [PROMPT],
      providers: [methodologistProvider(onCases, apiKey, playbook, (c) => review(c), name)],
      tests: onCases.map((c) => ({ description: c.id, vars: { caseId: c.id } })),
    },
    // The provider calls the model itself, so promptfoo has no answer to cache.
    { cache: false, maxConcurrency: MAX_CONCURRENCY },
  );
  const summary = await record.toEvaluateSummary();
  return collectRun(name, onCases, summary.results);
}

function reportFailed(name: string, failed: { caseId: string; error: string }[]) {
  console.error(`\nNo metrics for ${name}: the Methodologist gave no answer for these Materials.`);
  for (const f of failed) console.error(`- ${f.caseId}: ${f.error}`);
}

const cases = loadCases();
const chains = loadChains();
const [today, ...others] = VARIANTS as [Variant, ...Variant[]];

const skipped = others.filter((v) => status(v, variantSettings) !== null);
for (const v of skipped)
  console.log(`Skipped ${v.name} (${v.model}): ${status(v, variantSettings)}. ${v.source}`);

const baseline = await runVariant(today, cases);
if (baseline.failed.length > 0) {
  reportFailed(today.name, baseline.failed);
  console.error("Without the baseline nothing can be compared. Run the command again.");
  process.exit(1);
}

const runs: VariantRun[] = [];
/** The runs of the decision models: they cover some kinds only, so they stay out of the frontier and the limits. */
const decisions: { variant: Variant & { covers: readonly string[] }; run: VariantRun }[] = [];
const models = new Map<string, string>();
const modelsOf = (v: Variant) =>
  v.model ?? [...new Set(cases.map((c) => caseModel(c, apiKey).model))].join(", ");
models.set(today.name, modelsOf(today));
for (const variant of others.filter((v) => status(v, variantSettings) === null)) {
  const { run, failed } = await runVariant(variant, cases);
  if (failed.length > 0) {
    // A run with a gap would flatter the variant, so it is left out of the comparison.
    reportFailed(variant.name, failed);
    continue;
  }
  if (isDecisionModel(variant)) {
    decisions.push({ variant, run });
    continue;
  }
  runs.push(run);
  models.set(variant.name, modelsOf(variant));
}

for (const run of [baseline.run, ...runs])
  console.log(`\n${formatReport(run, computeMetrics(cases, run), models.get(run.name)!)}`);

// The findings of each case, saved before the slow blocks below. The next run overwrites the file.
const findingsPath = path.join(import.meta.dirname, "../..", FINDINGS_FILE);
mkdirSync(path.dirname(findingsPath), { recursive: true });
writeFileSync(
  findingsPath,
  `${JSON.stringify(findingsFile(cases, [baseline.run, ...runs]), null, 2)}\n`,
);
console.log(`\nFindings of each case: ${FINDINGS_FILE}`);

// The rules: the line of this Edition joins the lines of the earlier runs, and they are compared.
console.log(
  `\n${saveRulesEntry({
    status: "run",
    choice: choiceName,
    revision: rules.revision,
    edition: rules.edition,
    counts: countRules(baseline.run.results, playbook.checks),
  })}`,
);
console.log(`Lines of the rules: ${RULES_FILE}`);

console.log(`\n${formatComparison(analyze(cases, baseline.run, runs))}`);
for (const { variant, run } of decisions)
  console.log(`\n${formatDecisionModel(decisionResult(cases, baseline.run, run, variant.covers))}`);
console.log(
  `\n${formatThreshold(
    [baseline.run, ...runs].map((run) => metricsAtThreshold(cases, run, IMPORTANCE_THRESHOLD)),
    IMPORTANCE_THRESHOLD,
  )}`,
);

// The chains of hand-made versions: today's Methodologist reviews each version, and the stop rules
// read what it stored.
const versions = chains.flatMap((chain) =>
  chain.versions.map((_, round) => chainVersionCase(chain, round)),
);
const reviewed = await runVariant(today, versions, `${today.name}-chains`);
if (reviewed.failed.length > 0) reportFailed(`${today.name} on the chains`, reviewed.failed);
else {
  const findings = new Map(reviewed.run.results.map((r) => [r.caseId, r.findings]));
  const stored = {
    name: today.name,
    chains: chains.map((chain) => ({
      caseId: chain.id,
      rounds: chain.versions.map((_, round) => findings.get(`${chain.id}#${round}`)!),
    })),
  };
  console.log(`\n${formatStopRules(chains, stored, IMPORTANCE_THRESHOLD)}`);
}

const pairwise = await Promise.all(chains.map((chain) => comparePairs(chain, apiKey, undefined)));
console.log(`\n${formatPairwise("today's model", pairwiseMetrics(chains, pairwise))}`);
process.exit(0);
