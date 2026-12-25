# Methodologist evaluation report

**The eval of the Methodologist is removed ([ADR 0045](adr/0045-gpt-6-sol-changes-the-textbook.md)).** This report is history: its commands no longer exist.

This report is for the owner. It says which change to the Methodologist gives better quality, and what the change costs in price and time. The owner reads it and chooses between two limits.

**The review of «Конспект» is removed ([ADR 0044](adr/0044-gpt-6-sol-writes-the-digest-and-the-words.md)).** The Methodologist now reviews the Textbook edit only, and the eval runs the edit cases only. The Digest cases, the chains of versions, the stop rules and the pairwise comparison are gone. All numbers about the Digest below are history. The totals of the three runs count the Digest cases too, so do not compare them with a new run.

**Status: three paid runs, all on 2026-12-17.** «Third run» right below holds the current numbers: Qwen3.6-27B with the quote check. «Second run» is the narrower instructions on Qwen3.5-397B with the decision models. The tables after it, from «What was measured» on, are the first run; they stay for comparison.

**From 2026-12-17 the base model of `today` is `Qwen/Qwen3.6-27B`. The numbers in this report were measured with `Qwen/Qwen3.5-397B-A17B`.**

**The eval now selects findings by quotes, as production does.** Each review drops the findings whose quotes are not found in the Digest, the Source texts or the edit text, and every variant is measured after this selection. A «пропуск» finding is counted by its source quote. The numbers below are of the old selection, so they are not comparable with the next run until the operator makes a new paid run. The findings file `.reports/methodologist-findings.json` lists, for each case, the dropped findings with their reasons next to the kept ones. The decision models (Jev, Clef 2) do not use remarks and stay as they were.

## Old and new rules

The Methodologist eval reads its rules from an Edition in the local database, not from the files built into the code ([ADR 0022](adr/0022-standards-in-the-database.md)). It builds its prompts with the same code as the live work. It takes the current revision of the text standards. `--revision <N>` takes a revision by its number. `--edition <hash>` takes an older Edition by its hash, with its old file of Russian rules.

Every run counts three things in the Russian text that the Methodologist writes to the Tutor:

- **Code-check violations:** sentences that are too long, forbidden words and stop words, as the check of the Edition finds them.
- **Findings «простой русский»:** the findings of this kind in the answers.
- **English words outside quotation marks:** words in Latin letters outside «…», "…" and “…”. An example in the learned language must stand in quotation marks.

The new rules pass when they give no more violations and no more findings than the old ones, and no English words outside quotation marks.

**Status: не прогнано.** The task that built this comparison ran on a machine with no database file and no model keys, so no number exists yet. The lines below stay empty until the team runs both commands.

| Rules                              | Result                                                                   |
| ---------------------------------- | ------------------------------------------------------------------------ |
| Old Edition (before the standards) | не прогнано: no local D1 file and no `DEEPINFRA_API_KEY` on this machine |
| New Edition (current revision)     | не прогнано: no local D1 file and no `DEEPINFRA_API_KEY` on this machine |

To fill the two lines:

1. Put a copy of a D1 file in the folder of `wrangler dev`, or set `EVAL_D1_FILE=<path>` in `apps/api/.dev.vars`. Use a dev or test file, never the production volume ([production rules](../.claude/rules/production.md)). The eval opens it read-only. Without a file it stops with a message and writes «не прогнано» with the reason. It never falls back to the built-in files.
2. Run `mise run eval:methodologist --edition <hash of the old Edition>`. Take the hash from the table `playbook_edition` of that file.
3. Run `mise run eval:methodologist` for the current revision, or `mise run eval:methodologist --revision <N>`.
4. The command prints the report of the rules and saves it in `.reports/methodologist-rules.json`. Each line holds the revision number and the Edition hash. When both runs are saved, the report ends with «Новые правила не хуже прежних» or says what is worse. Copy the two lines into the table above.

The check of the code uses the stop words of the Edition it runs on. An Edition from before the standards has no stop words, so its violations are counted without them.

## Third run

Run late on 2026-12-17 after two changes reached `main`: the Methodologist runs on `Qwen/Qwen3.6-27B`, and a remark needs a quote that the code finds in the text (and, for «факт» and «пропуск», in the Sources); the code drops the rest before the revision round. 29 Materials. `vote-3` has no result: one of its answers had no `passed`.

| Variant          | Recall | Precision | Quality | False alarms on clean Materials | Price (× today) | Time (× today) | On the frontier |
| ---------------- | ------ | --------- | ------- | ------------------------------- | --------------- | -------------- | --------------- |
| `today`          | 79%    | 52%       | 0.662   | 18%                             | 1.00× ($0.0163) | 1.00× (97.0 s) | yes             |
| `deepseek-flash` | 74%    | 32%       | 0.539   | 73%                             | 0.08×           | 0.02×          | yes             |
| `vote-2`         | 68%    | 68%       | 0.560   | 9%                              | 2.18×           | 1.57×          | no              |
| `verify`         | 63%    | 75%       | 0.617   | 9%                              | 1.37×           | 0.97×          | no              |

- **Both limits: keep today's Methodologist.** No variant beats it in quality inside 2× its price.
- **Against the first run** (Qwen3.5-397B, no quote check): recall 79% as before, precision 52% against 29%, false alarms on clean Materials 18% against 75%. Price $0.0163 against $0.0129 (+26%), time 97 s against 62 s.
- **With only the errors of weight 2 or more:** recall 92%, precision 57%.
- **«шаблон»** still has no real finding (3 findings, 0 real); every other kind has a precision of 40% or more.
- **`vote-2` and `verify`** raise precision to 68–75% and cut false alarms to 9%, but they miss more errors (recall 63–68%), so their quality is lower.
- **Jev and Clef 2** give the same result as in the second run: they find 29% of the «факт» and «добавлено» errors, against 100% for today's Methodologist.
- **Stop rules:** «two rounds, stop when stuck» ends each chain at the best version the chain has; one round, as today, leaves an error in two of the three chains. **Pairwise «before / after»:** today's model picked the better version in 5 of 6 pairs.

## Second run

Run on the evening of 2026-12-17 with `mise run eval:methodologist`, 29 Materials (14 + 3 for the Digest, 12 + 1 for Textbook edits; the three new ones are clean). The DeepInfra balance ran out near the end: `vote-3`, `verify` and the stop rules and pairwise comparison on the chains have no result (HTTP 402). In the first run `vote-3` and `verify` were off the frontier.

| Variant          | Recall | Precision | Quality | False alarms on clean Materials | Price (× today) | Time (× today) | On the frontier |
| ---------------- | ------ | --------- | ------- | ------------------------------- | --------------- | -------------- | --------------- |
| `today`          | 79%    | 31%       | 0.424   | 64%                             | 1.00× ($0.0113) | 1.00× (68.4 s) | yes             |
| `deepseek-flash` | 68%    | 20%       | 0.359   | 91%                             | 0.10×           | 0.03×          | yes             |
| `qwen3.6-27b`    | 79%    | 50%       | 0.667   | 45%                             | 1.28×           | 0.79×          | yes             |
| `vote-2`         | 89%    | 49%       | 0.726   | 45%                             | 2.11×           | 2.05×          | yes             |

- **Limit A** (at most today's price and time): keep today's Methodologist. **Limit B** (at most twice): `qwen3.6-27b`. `vote-2` is a little better but costs 2.11× and takes 2.05× the time, so it is outside limit B.
- **The narrower instructions helped a little.** Today's precision rose from 29% to 31% and the false alarms on clean Materials fell from 75% to 64%, at the same recall. «шаблон» findings fell from 14 to 6 (1 real); «пропуск» has 9 findings, 3 real. «факт» now has 19 findings and 4 real (21% precision, against 38% in the first run).
- **`qwen3.6-27b` is the best choice.** Precision 50% against 31%, false alarms 45% against 64%, the same recall, faster (54 s against 68 s), 28% dearer (about $0.003 more for one review). With only the errors of weight 2 or more: recall 85%, precision 55%, false alarms 41% (today 77%, 28%, 65%).
- **Repeats** are found by the Code Check now: «дубль» recall 100% for every variant.

### Decision models: Jev and Clef 2

They check each claim against the sources and cover «факт» and «добавлено» only. Today is counted over the same kinds. Made-up examples are left out, except in the line «with examples checked». The tuned threshold is tuned and measured on the same 29 Materials, so it is optimistic.

| Variant                     | Threshold | Recall | Precision | False alarms | Price for a Material | Time  |
| --------------------------- | --------- | ------ | --------- | ------------ | -------------------- | ----- |
| `today`                     | –         | 71%    | 21%       | 45%          | $0.0113              | 68 s  |
| `jev`                       | 0.50      | 29%    | 12%       | 32%          | $0.0001              | 0.2 s |
| `jev` (tuned)               | 0.05      | 29%    | 67%       | 5%           | $0.0001              | 0.2 s |
| `clef-2`                    | 0.50      | 29%    | 7%        | 45%          | $0.0004              | 0.3 s |
| `clef-2` (tuned)            | 0.10      | 29%    | 67%       | 5%           | $0.0004              | 0.3 s |
| `clef-2` (examples checked) | 0.10      | 86%    | 26%       | 23%          | $0.0004              | 0.3 s |

- **They cannot replace the Methodologist.** They raise few false alarms and cost a fraction of a cent, but they miss 7 of 10 errors of their kinds. The other 13 of 19 errors (пропуск, шаблон, простой русский, слиты ракурсы, дубль) are outside what they check.
- **Clef 2 finds made-up examples.** With the examples checked it found all 3 planted made-up examples (Jev found none), at the cost of 16 false flags among 71 example claims and 5 of 22 clean Materials flagged.
- The error of `edit-09-wrong-example` («Yo comió paella.») is in no checked claim of either model.

**The paid run was done on 2026-12-17** with `mise run eval:methodologist` on the 26 Materials. It cost about $3.60. Every number below comes from that run. The pairwise «before / after the revision» comparison has no result: one of its model calls hung for 20 minutes, because a model call has no timeout, and the operator stopped the run after every other block was printed.

## What was measured (first run)

- **The set.** 26 Materials with known errors: 14 for the Digest and 12 for Textbook edits. Some are clean. The files are in `evals/methodologist/cases/`.
- **The baseline.** The Methodologist that runs today, with one call for each Material. Its model is `Qwen/Qwen3.5-397B-A17B`. Every other variant is compared with it.
- **The variants.** Each one is a setting of the eval. The pipeline does not know them. [ADR 0019](adr/0019-variants-of-the-methodologist-eval.md) describes them.

| Variant          | What it is                                                                                                                                             |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `today`          | The baseline: the current Methodologist, one call.                                                                                                     |
| `deepseek-flash` | `deepseek-ai/DeepSeek-V4.1-Flash`, one call.                                                                                                           |
| `qwen3.6-27b`    | `Qwen/Qwen3.6-27B`, one call. The operator confirmed the id and the price ($0.32 / $3.20 for a million tokens) in the DeepInfra catalog on 2026-12-17. |
| `vote-2`         | Two runs of today's Methodologist. A finding stays when both runs report it.                                                                           |
| `vote-3`         | Three runs of today's Methodologist. A finding stays when two runs report it.                                                                          |
| `verify`         | Today's Methodologist, then one more call to check each finding alone.                                                                                 |

## How a finding is counted

- **A match.** A finding matches an expected error when the error kind is the same and the two quotes overlap. Quotes overlap when they share a run of words that is at least half of the shorter quote. Case and punctuation do not count.
- **A repeat found by code.** The Code Check of a Textbook edit stops a repeated Topic or Entry before the Methodologist runs. For each repeat it finds, the eval adds one finding of the kind «дубль» to the result of every variant. Its quote is the title of the new Topic or Entry. If the model reports the same repeat too, it counts once. This adds no model call and no price.
- **Recall** of a kind: the share of the expected errors of this kind that a finding matched.
- **Precision** of a kind: the share of the findings of this kind that match an expected error.
- **Quality** is one number for the frontier: the mean over the error kinds of the F1 of the kind's recall and precision. A finding of a kind that nobody expected lowers it.
- **Price and time** are for one Material, with every call of the variant counted. The report gives them as a multiple of the baseline: 1.00× is today. A model with no known price shows «price unknown», never $0.

## Recall for each error kind

| Variant          | факт | пропуск | добавлено | дубль | слиты ракурсы | шаблон | простой русский | All kinds |
| ---------------- | ---- | ------- | --------- | ----- | ------------- | ------ | --------------- | --------- |
| `today`          | 100% | 100%    | 100%      | 0%    | 100%          | 0%     | 100%            | 79%       |
| `deepseek-flash` | 80%  | 100%    | 100%      | 0%    | 100%          | 50%    | 75%             | 74%       |
| `qwen3.6-27b`    | 60%  | 100%    | 100%      | 0%    | 100%          | 50%    | 100%            | 74%       |
| `vote-2`         | 80%  | 100%    | 100%      | 0%    | 100%          | 0%     | 100%            | 74%       |
| `vote-3`         | 100% | 100%    | 100%      | 0%    | 100%          | 0%     | 100%            | 79%       |
| `verify`         | 80%  | 100%    | 50%       | 0%    | 0%            | 0%     | 50%             | 53%       |

## Precision for each error kind

| Variant          | факт | пропуск | добавлено | дубль | слиты ракурсы | шаблон | простой русский | All kinds |
| ---------------- | ---- | ------- | --------- | ----- | ------------- | ------ | --------------- | --------- |
| `today`          | 38%  | 30%     | 50%       | –     | 33%           | 0%     | 50%             | 29%       |
| `deepseek-flash` | 25%  | 16%     | 22%       | 0%    | 100%          | 2%     | 21%             | 13%       |
| `qwen3.6-27b`    | 38%  | 33%     | 67%       | –     | 100%          | 7%     | 67%             | 33%       |
| `vote-2`         | 29%  | 50%     | 100%      | –     | 100%          | 0%     | 100%            | 39%       |
| `vote-3`         | 46%  | 30%     | 100%      | –     | 100%          | 0%     | 57%             | 35%       |
| `verify`         | 44%  | 43%     | 50%       | 0%    | 0%            | 0%     | 50%             | 34%       |

## Price and time for each Material

Each value is a multiple of the baseline. The baseline row is 1.00× by definition.

| Variant          | Price (× baseline) | Time (× baseline) | False alarms on clean Materials |
| ---------------- | ------------------ | ----------------- | ------------------------------- |
| `today`          | 1.00×              | 1.00×             | 75%                             |
| `deepseek-flash` | 0.09×              | 0.03×             | 88%                             |
| `qwen3.6-27b`    | 1.30×              | 1.22×             | 50%                             |
| `vote-2`         | 1.66×              | 1.37×             | 50%                             |
| `vote-3`         | 2.80×              | 2.65×             | 75%                             |
| `verify`         | 3.72×              | 7.41×             | 63%                             |

The baseline for one Material costs: $0.0129 (price), 61.6 s (time).

## Pareto frontier of quality and price

A variant is on the frontier when no other variant is at least as good in quality and at least as cheap, and better in one of the two. A variant with an unknown price cannot be compared, so it stays off the frontier.

| Variant          | Quality | Price (× baseline) | On the frontier |
| ---------------- | ------- | ------------------ | --------------- |
| `today`          | 0.407   | 1.00×              | yes             |
| `deepseek-flash` | 0.341   | 0.09×              | yes             |
| `qwen3.6-27b`    | 0.526   | 1.30×              | yes             |
| `vote-2`         | 0.584   | 1.66×              | yes             |
| `vote-3`         | 0.546   | 2.80×              | no              |
| `verify`         | 0.310   | 3.72×              | no              |

## What the numbers say

- **The Methodologist reports too many errors that are not there.** Today it finds 79% of the real errors, but only 29% of its findings are real, and it reports an error in 75% of the clean Materials. Each false finding sends a good draft into a revision round.
- **«шаблон» is the worst kind.** Today it reported 14 «шаблон» findings, and none of them was real. «пропуск» is next: 10 findings, 3 real. Both point at the instructions of the Methodologist in the Playbook, not at the model, so a change of the Playbook can lower them at no extra price.
- **«дубль» is never found.** No variant found the two duplicates of the set. A duplicate Entry or Topic can be found by a Code Check, without a model. Since then the Code Check of a Textbook edit finds both by word stems, before the Methodologist runs; these numbers come from before that change.
- **`vote-2` is the best variant.** Its quality is 0.584 against 0.407 today (+43%). Its precision is 39% against 29%, and its false alarms on clean Materials fall from 75% to 50%; with only the errors of weight 2 or more, from 71% to 36%. It costs 1.66× today's price ($0.0215 against $0.0129 for one review) and 1.37× the time.
- **`qwen3.6-27b` is a cheaper step up.** Quality 0.526 at 1.30× the price, false alarms 50%.
- **`deepseek-flash` is cheap and poor.** It costs a tenth of today and answers in 2 s, but only 13% of its findings are real and it reports an error in 88% of the clean Materials.
- **`vote-3` and `verify` are off the frontier.** They cost 2.8× and 3.7× today and are not better than `vote-2`. `verify` also drops real findings: its recall is 53%.
- **Stop rules.** On the three chains of versions, «two rounds, stop when stuck» reached a version with no important error where today's single round left one, and it stopped after one round when a round did not help. Three chains are too few to decide on; the next request measures it on more.
- **The set is small.** 19 expected errors in 26 Materials. A difference of one finding moves a kind's recall by 20–50%, so read the kinds as a direction, not as exact numbers.

## The two recommendations (first run)

There are two limits. The limit applies to price and to time for one Material, against the baseline. The owner chooses between them after reading this report.

For each limit, the recommendation is the variant with the best quality among the variants that:

- keep price and time inside the limit, and
- have a higher quality than the baseline.

If two variants tie on quality, the cheaper one wins. If no variant beats the baseline inside the limit, the answer is «keep today's Methodologist».

| Limit                 | Price and time            | Recommendation             |
| --------------------- | ------------------------- | -------------------------- |
| A: no more than today | At most 1.0× the baseline | Keep today's Methodologist |
| B: up to twice today  | At most 2.0× the baseline | `vote-2`                   |

## How the operator fills the report

1. Put `DEEPINFRA_API_KEY=<your key>` in `apps/api/.dev.vars`. Without the key the command stops before any call.
2. Confirm the model id and the price of `qwen3.6-27b` in the DeepInfra catalog. Then set `confirmed` to `true` in `evals/methodologist/variants.ts`. Without this, the variant stays out of the run.
3. Run `mise run eval:methodologist`. It is manual and paid; `mise run check` and CI never run it. [ADR 0018](adr/0018-promptfoo-for-the-methodologist-eval.md) explains why.
4. Copy the numbers from the printed output into the tables above when you run it again. The output has one block for each variant, then the block «Variants side by side», then two lines, «Limit A» and «Limit B». Those two lines are the recommendations. The module `evals/methodologist/metrics.ts` computes them.
   The run also saves every finding of every Material in `.reports/methodologist-findings.json`: its kind, its quote, and `matchesReference`, which says whether it matches the reference answer. In a clean Material no finding matches. A «дубль» finding of the Code Check is in this file too. The next run overwrites the file. Use it to see which «шаблон» and «пропуск» findings were wrong.
5. Change the status line at the top of this report.

The recommendation logic is tested without a key, on recorded answers, in `evals/methodologist/metrics.test.ts`.

## What the next request should add to the pipeline

The eval changes nothing in the pipeline. The next request makes the owner's choice real. What it adds depends on the recommendation:

- **A model.** Change the default model of the Methodologist in `apps/api/src/shared/models/roles.ts`, for the Digest and for Textbook edits. Add the price of the model to the price table of the API, because the API shows a price of 0 for a model it does not know.
- **A vote.** Add several runs of the review to the Digest and Textbook review code, at the temperature the eval used (0.7), with the voting rule. The voting code is in `evals/methodologist/wrappers.ts`; the pipeline cannot import it from there, so the request moves it into the scope.
- **A check of each finding.** Add one call for each finding after the review, with the check from `evals/methodologist/wrappers.ts`. Move it into the scope in the same way.
- **«Keep today's Methodologist».** Add nothing to the Methodologist.

Whatever is chosen, the request should also:

- Count the price and time of every call of a Material, not only the first.
- Keep the reference set and rerun the eval after the change, to see that the numbers hold.
- Decide whether the revision rounds use the error weights and stop rules of [ADR 0019](adr/0019-variants-of-the-methodologist-eval.md). The eval scores them on stored reports only. No result of theirs is in this report, and the pipeline does not use them.
