# The quote check accepts a quote when 0.9 of its words are found

**The eval of the Methodologist is removed ([ADR 0045](0045-gpt-6-sol-changes-the-textbook.md)).** The test and the cases below are gone with it. The threshold stays.

The quote check of the Methodologist («Методист») drops a finding whose quote is not in the text. A quote with a little damage still counts as found: a share of its words must be found, in order, in one place of the text. That share is the threshold `PROOF_THRESHOLD` in `apps/api/src/scopes/digest/proof.ts`. The first task set it to 0.85 as a start value. This record gives the value a proof from the reference cases, with no paid model call.

**Decision:** the threshold is **0.9**.

- **The data.** The test `evals/methodologist/proofThreshold.test.ts` takes the 13 expected quotes of 4 words or more from the 29 reference cases. A shorter quote must match exactly, so it has no threshold. The code is in `evals/methodologist/proofThreshold.ts`.
- **Light damage.** Each quote is searched in its own text after it gets other case, other spaces, other quote marks, all three together, and one changed word (each word in turn). One changed word counts as light damage only in a quote of 10 words or more. There are 151 damaged quotes.
- **Wrong quotes.** The quote of one case is searched in the text of each other case. A case that holds the quote whole is skipped: the chains and some cases are made of other cases and share text. 357 pairs are left.
- **The value.** The test tries the thresholds from 0.6 to 1.0 in steps of 0.05. It takes the lowest one that keeps no wrong quote.

| Threshold | Light damage lost (of 151) | Wrong quotes kept (of 357) |
| --------- | -------------------------- | -------------------------- |
| 0.60      | 0                          | 22                         |
| 0.65–0.75 | 0                          | 21                         |
| 0.80      | 0                          | 14                         |
| 0.85      | 0                          | 14                         |
| **0.90**  | **2**                      | **0**                      |
| 0.95      | 40                         | 0                          |
| 1.00      | 99                         | 0                          |

**Why 0.9 and not 0.85:** at 0.85 the quote of «digest-10-contradiction», of 8 words, is kept in 14 other cases where only a similar sentence stands. 7 of its 8 words are there, and 7 of 8 is 0.875. A threshold below 0.875 keeps such a quote. At 0.9 it is dropped. This is the case the check exists for: a quote that the model did not take from the text.

**The price of 0.9:** one changed word is accepted only in a quote of 10 words or more, because 9 of 10 is 0.9. In a quote of 4 to 9 words one changed word makes a share below 0.9, and the finding is dropped. The data cannot do better: to accept one changed word in a quote of 4 words the threshold must be 0.75 or lower, and then 21 wrong quotes are kept. A dropped finding of this kind is a lost remark; a kept wrong one is a false remark. The task chose to keep no false remark.

**Found while tuning, not changed here:** at 0.9 two light damages are lost for a reason that is not the threshold. In «edit-06-merged-angles» the quote has 16 words. If the last word, or the one before it, is changed, 15 of 16 words are found, which is 0.94. The check still says «not found». The window search in `foundNearly` skips a window that is less than half a span from a window it tried before, and the earlier window ends before the end of the quote. Without that skip, 0.9 loses no light damage at all. Matching rules are out of this task. A later task can fix the skip; the test `proofThreshold.test.ts` then fails on the list of two lost damages, and the list must be emptied.

**Considered options:**

- **0.85, the start value.** It keeps 14 wrong quotes. Rejected.
- **0.8 or lower.** It accepts one changed word in a quote of 5 words, but keeps 14 to 22 wrong quotes. Rejected.
- **0.95 or 1.0.** It drops 40 and 99 of 151 light damages. Rejected.
- **Count one changed word as light damage in every quote.** No threshold then accepts all light damage and no wrong quote: the two limits cross between 0.75 and 0.9. Rejected as a definition; the table above shows the cost.
- **Tune with a paid run.** It costs money and the data here is enough for a first value. The operator may change the value after the paid run.

**What this does not cover:** the paid run of the eval, any change of the matching rules and the fix of the window skip. The set is small: 13 quotes and 29 cases. A change of the cases or of the matching rules can move the value, so the test fails when the chosen value and `PROOF_THRESHOLD` differ.
