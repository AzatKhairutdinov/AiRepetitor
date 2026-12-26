# The Methodologist eval compares variants that are settings of the eval

**The eval of the Methodologist is removed ([ADR 0045](0045-gpt-6-sol-changes-the-textbook.md)).** This report is history: its commands no longer exist.

The eval of ADR 0018 measures today's Methodologist. The request needs to know which change gives better quality inside a limit of price and time. This record says what the variants are, and how the eval scores them. Nothing here changes the pipeline, `content/` or the version that the system saves.

**Decision:** every variant is a setting of the eval in `evals/methodologist/`. The command builds each variant as a promptfoo provider in `eval.ts`, as ADR 0018 chose, and does not use a YAML file.

- **Models.** `variants.ts` lists today's model, `deepseek-ai/DeepSeek-V4.1-Flash` and one more candidate, `Qwen/Qwen3.6-27B`. The repository confirms the first two: `roles.ts` and `prices.ts`. No source in the repository confirms the id of the third, so the config marks it «not confirmed» and the command skips it. The price of the third comes from `docs/research/model-selection.md` and sits in the eval price table. The operator checks both in the DeepInfra catalog, then sets `confirmed` to `true`.
- **Voting.** Two or three runs of today's Methodologist at the temperature 0.7: at the real 0.2 the runs agree too often for a vote to mean anything. A finding stays when more than half of the runs report it. Two findings are the same when the kind is equal and the quotes overlap, the rule of the metrics.
- **Chain-of-verification.** After the base review, each finding gets its own call: the inputs of the real review and the claim (kind and quote). The model answers `confirmed` true or false, and a finding that is not confirmed is dropped. The check does not see the other findings.
- **Pairwise comparison.** For a chain of versions, the model reads each pair of neighbours, the version before and the version after, in both orders. It says which one is better. When the two orders disagree, the pair is «same». The measure is how often the verdict equals the true one: the version with less important error is better. It is a different measure from recall, so it has its own line in the output and is not part of the recommendation.
- **Several calls.** A wrapper returns every call it made. Price, time and tokens of a Material are the sums over all of them. One call without a price makes the price of the Material unknown, never 0. Calls of a vote run at the same time, but their times are added, so the time is the work that was paid for, not the wait.
- **Weights and the importance threshold.** A weight is a number from 1 to 3 for each error kind: «факт» 3; «пропуск», «добавлено», «дубль» and «слиты ракурсы» 2; «шаблон» and «простой русский» 1. An error is important when its weight is at least the threshold, 2 by default. The scoring drops the errors below the threshold, expected and found alike, over a stored run. A Material that holds only small errors becomes clean. The task did not define importance; this is the choice, and `scoring.ts` is the one place to change it.
- **Stop rules.** A rule says when a chain of revision rounds ends: a round limit, «stop when the review is clean» and «stop when a round did not lower the weight of the important errors». The scoring reads the findings stored for each version of a chain and reports the round where the rule ends the chain, with its reason. It also reports the weight of the errors that the version of that round still holds, and the earliest round with the least weight. The chains are hand-made: `cases/chains/` holds a draft, a version after round 1 and a version after round 2 with their known errors, so no call to the Tutor is needed. They are kept apart from the reference set, so the counts of the set do not change.

**Considered options:**

- **Keep the variants in a YAML file.** The YAML needs a list that must match the code of the wrappers. The script avoids the copy.
- **One weight for the whole set.** It hides the difference between a false fact and a long sentence, which is the point of weights.
- **Add the third model with an id from memory.** A wrong id fails the paid run late, and a wrong price spoils the recommendation. The mark «not confirmed» costs nothing.

**What this does not cover:** the report, its recommendation text, and the paid run. The operator makes the run with a key.

**See also:** [ADR 0020](0020-decision-models-in-the-methodologist-eval.md) adds the decision models Jev and Clef 2 as variants that check the claims of a text.
