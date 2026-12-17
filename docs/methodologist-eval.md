# Methodologist evaluation report

This report is for the owner. It says which change to the Methodologist gives better quality, and what the change costs in price and time. The owner reads it and chooses between two limits.

**Status: the instructions, the Code Check and the counting changed after the run below. The numbers are not up to date until the operator runs the paid eval again and fills the tables.** What changed since the run: the instructions for «шаблон» and «пропуск» in the Digest are narrower; the Code Check of a Textbook edit finds a repeated Topic or Entry by word stems; and the eval counts each repeat that the Code Check finds as a found «дубль» (see «How a finding is counted»). The recall of «дубль» was 0% in the run, because the code did not stop the two duplicates yet; with the change the two duplicates count as found, so the recall of «дубль» and of all kinds is higher by about 2 of 19 errors.

**The paid run was done on 2026-12-17** with `mise run eval:methodologist` on the 26 Materials. It cost about $3.60. Every number below comes from that run. The pairwise «before / after the revision» comparison has no result: one of its model calls hung for 20 minutes, because a model call has no timeout, and the operator stopped the run after every other block was printed.

## What was measured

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

## The two recommendations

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
