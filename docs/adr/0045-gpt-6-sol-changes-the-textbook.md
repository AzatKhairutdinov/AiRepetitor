# GPT-6.2 Sol changes «Учебник» from a list of its contents

This is the third step of the move to GPT-6.2 Sol ([0042](0042-the-lesson-moves-to-gpt-6-sol.md), [0044](0044-gpt-6-sol-writes-the-digest-and-the-words.md), [task](https://127.0.0.1:19173/tasks/9cbb87fa-7368-465a-b851-5995aacf0742)). DeepSeek wrote the change of «Учебник», Qwen reviewed it, and DeepSeek revised it. Now the lesson model writes the change, and no model reviews it.

**The contents list.** The model gets all Topics and one line for each Entry: its title and main form, up to 80 characters. It gets in full only the Entries whose titles the Digest names, then other Entries of their Topics, 12 at most. «Сделать заново» also gives the Entries of the lesson.

**More Entries, once.** The model names Entries in `needEntries`, or it changes an Entry that it did not get in full. Then one more request adds one user message with these Entries. A lesson has one such request at most. The second answer goes to the Code Checks.

**Pairs that are not mistakes.** Since [0046](0046-the-app-keeps-no-mistakes.md) this paragraph no longer holds: there are no pairs and no `falseMistakes`. The model lists in `falseMistakes` the «wrong» phrases that are correct language. Code removes these pairs from «Конспект» and from the change, in the same write as the change. A correction view with no pair left becomes a simple table.

**No review.** The Code Checks, their fixes and the trim stay ([0027](0027-add-the-correct-part-of-a-textbook-edit.md), [0041](0041-code-checks-formulas-pairs-and-heard-examples.md), [0043](0043-a-code-fix-writes-only-the-broken-parts.md)). A lesson with no fix and no more Entries takes 3 requests.

**The calls.** They are writing calls like those of «Конспект» (0044). A later request keeps the first messages, so it reads them from the prompt cache. The cost step `textbookEdit` counts all of them.

**No answer keeps «Конспект».** The app tries the change once more later. Then it shows «Не получилось дополнить Учебник» and «Повторить».

**What is removed.** The Methodologist of «Учебник», its prompts and its settings, and `REVISION_ROUNDS`. The evaluation of the Methodologist is removed too, with promptfoo. All its cases were changes of «Учебник», and it had no case of «Тренажёр». This ends [0018](0018-promptfoo-for-the-methodologist-eval.md), [0019](0019-variants-of-the-methodologist-eval.md) and [0020](0020-decision-models-in-the-methodologist-eval.md). The threshold of [0021](0021-quote-match-threshold.md) stays.

**Considered options:**

- To keep the review by Qwen. Rejected: it takes more calls and more time.
- To give every Entry of a named Topic in full. Rejected: the request grows with «Учебник».
- A separate call that picks the Entries or judges the pairs. Rejected: it is one more call for each lesson.
- To keep the evaluation with no cases. Rejected: it measures nothing, and its code calls removed functions.

**Consequences:**

- An error of fact that no Code Check finds now reaches «Учебник».
- A new lesson has no «Версии» table. The versions of old lessons stay.
- The child flow and Processing get new versions. Restart recovery builds a new flow for a lesson in progress at the update, so the lesson finishes ([0004](0004-xstate-and-workflows.md)).
- Before the merge into `main`, the operator adds `OPENAI_API_KEY` to production. Without the key a lesson stops at the check of the files.
