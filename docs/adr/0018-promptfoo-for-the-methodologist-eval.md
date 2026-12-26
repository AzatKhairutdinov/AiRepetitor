# promptfoo measures the Methodologist

**The eval of the Methodologist is removed ([ADR 0045](0045-gpt-6-sol-changes-the-textbook.md)).** This report is history: its commands no longer exist.

The team wants to change the Methodologist: another model, more than one call, a check of each finding. Before any change, it needs a number for the Methodologist that runs today. Without the number, nobody can say that a variant is better, or what it costs.

**Decision:** the eval uses promptfoo, a dev dependency of the repository. It lives in `evals/methodologist/`.

- **What runs.** promptfoo runs a provider for each case of the reference set. The provider builds the messages with the builders of the API, calls the model with `chat`, and reads the answer with `parseJson` and `readReview`. So the eval and the real Methodologist share the messages, the model call and the answer reader. The provider returns the findings, the tokens, the wall-clock time and the price of each call.
- **Why promptfoo.** It is a TypeScript tool, so it runs in the toolchain of the repository and imports the code of the API directly. It runs the cases with a limit of calls at once, and it keeps the results of each run. Later variants (other models, voting, a check of each finding) are more providers in the same run.
- **How the code uses it.** The runner calls promptfoo from a script (`evals/methodologist/eval.ts`), not through a YAML file. The cases are files of the reference set, and the script builds the tests from them, so no list of cases can go out of date. The metrics (recall, precision, false alarms, price, time) are our own module, because they count over the whole set and not for one case.
- **Price.** `costMicroUsd` of the API prices the models that run today. A table of the eval prices candidate models. A model that no table knows shows «price unknown», never 0. The table of candidates is empty until the operator adds a candidate with the price of the DeepInfra catalog.
- **The command.** `mise run eval:methodologist` is manual and paid. It is not part of `mise run check` or CI, and `.github/` does not call it. The key `DEEPINFRA_API_KEY` comes from `apps/api/.dev.vars`; without it the command stops with a message before it calls a model. The tests of the eval run in `check` on recorded answers and stand-ins, so `check` calls no model. promptfoo keeps its data in `.reports/promptfoo`, which git ignores, and its telemetry and update check are off.

**Considered options:**

- **Our own harness.** It would be small, but it would be a second tool to keep, and the request does not allow it. promptfoo already runs cases, limits calls at once and stores results.
- **Python tools (for example DeepEval or Inspect).** They add a second toolchain: Python, its packages and its images. The Methodologist is TypeScript, so a Python tool could not import its message builders. It would copy the prompts, and a copy drifts.
- **promptfoo with a YAML config and the command line.** It needs a list of cases in the YAML that must match the folder of cases, and the loading of a TypeScript provider by file. The script avoids both, and the repository checks the types of the whole call.

**What this does not cover:** other models, voting, verification, comparison of pairs, the report and the paid run. The operator makes the paid run with a key.
