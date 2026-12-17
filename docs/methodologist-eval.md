# Methodologist evaluation report

This report is for the owner. It says which change to the Methodologist gives better quality, and what the change costs in price and time. The owner reads it and chooses between two limits.

**Status: the paid run is not done.** The operator fills every cell marked «operator fills» after the paid run. No number in this report comes from anywhere else. Until then, the report holds the layout, the rules and the way to get the answers.

## What was measured

- **The set.** 26 Materials with known errors: 14 for the Digest and 12 for Textbook edits. Some are clean. The files are in `evals/methodologist/cases/`.
- **The baseline.** The Methodologist that runs today, with one call for each Material. Its model is `Qwen/Qwen3.5-397B-A17B`. Every other variant is compared with it.
- **The variants.** Each one is a setting of the eval. The pipeline does not know them. [ADR 0019](adr/0019-variants-of-the-methodologist-eval.md) describes them.

| Variant          | What it is                                                                                                                                        |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `today`          | The baseline: the current Methodologist, one call.                                                                                                |
| `deepseek-flash` | `deepseek-ai/DeepSeek-V4.1-Flash`, one call.                                                                                                      |
| `qwen3.6-27b`    | `Qwen/Qwen3.6-27B`, one call. Its model id is not confirmed, so the command skips it until the operator confirms the id in the DeepInfra catalog. |
| `vote-2`         | Two runs of today's Methodologist. A finding stays when both runs report it.                                                                      |
| `vote-3`         | Three runs of today's Methodologist. A finding stays when two runs report it.                                                                     |
| `verify`         | Today's Methodologist, then one more call to check each finding alone.                                                                            |

## How a finding is counted

- **A match.** A finding matches an expected error when the error kind is the same and the two quotes overlap. Quotes overlap when they share a run of words that is at least half of the shorter quote. Case and punctuation do not count.
- **Recall** of a kind: the share of the expected errors of this kind that a finding matched.
- **Precision** of a kind: the share of the findings of this kind that match an expected error.
- **Quality** is one number for the frontier: the mean over the error kinds of the F1 of the kind's recall and precision. A finding of a kind that nobody expected lowers it.
- **Price and time** are for one Material, with every call of the variant counted. The report gives them as a multiple of the baseline: 1.00× is today. A model with no known price shows «price unknown», never $0.

## Recall for each error kind

The cells say «operator fills» until the paid run is done.

| Variant          | факт           | пропуск        | добавлено      | дубль          | слиты ракурсы  | шаблон         | простой русский | All kinds      |
| ---------------- | -------------- | -------------- | -------------- | -------------- | -------------- | -------------- | --------------- | -------------- |
| `today`          | operator fills | operator fills | operator fills | operator fills | operator fills | operator fills | operator fills  | operator fills |
| `deepseek-flash` | operator fills | operator fills | operator fills | operator fills | operator fills | operator fills | operator fills  | operator fills |
| `qwen3.6-27b`    | operator fills | operator fills | operator fills | operator fills | operator fills | operator fills | operator fills  | operator fills |
| `vote-2`         | operator fills | operator fills | operator fills | operator fills | operator fills | operator fills | operator fills  | operator fills |
| `vote-3`         | operator fills | operator fills | operator fills | operator fills | operator fills | operator fills | operator fills  | operator fills |
| `verify`         | operator fills | operator fills | operator fills | operator fills | operator fills | operator fills | operator fills  | operator fills |

## Precision for each error kind

| Variant          | факт           | пропуск        | добавлено      | дубль          | слиты ракурсы  | шаблон         | простой русский | All kinds      |
| ---------------- | -------------- | -------------- | -------------- | -------------- | -------------- | -------------- | --------------- | -------------- |
| `today`          | operator fills | operator fills | operator fills | operator fills | operator fills | operator fills | operator fills  | operator fills |
| `deepseek-flash` | operator fills | operator fills | operator fills | operator fills | operator fills | operator fills | operator fills  | operator fills |
| `qwen3.6-27b`    | operator fills | operator fills | operator fills | operator fills | operator fills | operator fills | operator fills  | operator fills |
| `vote-2`         | operator fills | operator fills | operator fills | operator fills | operator fills | operator fills | operator fills  | operator fills |
| `vote-3`         | operator fills | operator fills | operator fills | operator fills | operator fills | operator fills | operator fills  | operator fills |
| `verify`         | operator fills | operator fills | operator fills | operator fills | operator fills | operator fills | operator fills  | operator fills |

## Price and time for each Material

Each value is a multiple of the baseline. The baseline row is 1.00× by definition. The operator also writes the baseline's own price and time under the table.

| Variant          | Price (× baseline) | Time (× baseline) | False alarms on clean Materials |
| ---------------- | ------------------ | ----------------- | ------------------------------- |
| `today`          | 1.00×              | 1.00×             | operator fills                  |
| `deepseek-flash` | operator fills     | operator fills    | operator fills                  |
| `qwen3.6-27b`    | operator fills     | operator fills    | operator fills                  |
| `vote-2`         | operator fills     | operator fills    | operator fills                  |
| `vote-3`         | operator fills     | operator fills    | operator fills                  |
| `verify`         | operator fills     | operator fills    | operator fills                  |

The baseline for one Material costs: operator fills (price), operator fills (time).

## Pareto frontier of quality and price

A variant is on the frontier when no other variant is at least as good in quality and at least as cheap, and better in one of the two. A variant with an unknown price cannot be compared, so it stays off the frontier.

| Variant          | Quality        | Price (× baseline) | On the frontier |
| ---------------- | -------------- | ------------------ | --------------- |
| `today`          | operator fills | 1.00×              | operator fills  |
| `deepseek-flash` | operator fills | operator fills     | operator fills  |
| `qwen3.6-27b`    | operator fills | operator fills     | operator fills  |
| `vote-2`         | operator fills | operator fills     | operator fills  |
| `vote-3`         | operator fills | operator fills     | operator fills  |
| `verify`         | operator fills | operator fills     | operator fills  |

## The two recommendations

There are two limits. The limit applies to price and to time for one Material, against the baseline. The owner chooses between them after reading this report.

For each limit, the recommendation is the variant with the best quality among the variants that:

- keep price and time inside the limit, and
- have a higher quality than the baseline.

If two variants tie on quality, the cheaper one wins. If no variant beats the baseline inside the limit, the answer is «keep today's Methodologist».

| Limit                 | Price and time            | Recommendation                    |
| --------------------- | ------------------------- | --------------------------------- |
| A: no more than today | At most 1.0× the baseline | operator fills after the paid run |
| B: up to twice today  | At most 2.0× the baseline | operator fills after the paid run |

## How the operator fills the report

1. Put `DEEPINFRA_API_KEY=<your key>` in `apps/api/.dev.vars`. Without the key the command stops before any call.
2. Confirm the model id and the price of `qwen3.6-27b` in the DeepInfra catalog. Then set `confirmed` to `true` in `evals/methodologist/variants.ts`. Without this, the variant stays out of the run.
3. Run `mise run eval:methodologist`. It is manual and paid; `mise run check` and CI never run it. [ADR 0018](adr/0018-promptfoo-for-the-methodologist-eval.md) explains why.
4. Copy the numbers from the printed output into the tables above. The output has one block for each variant, then the block «Variants side by side», then two lines, «Limit A» and «Limit B». Those two lines are the recommendations. The module `evals/methodologist/metrics.ts` computes them.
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
