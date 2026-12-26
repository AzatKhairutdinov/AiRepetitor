# GPT-6.2 Sol writes «Конспект» and the lesson words in one request

> Since [0047](0047-a-fix-answers-only-the-named-items.md) the writer and its fixes use the Responses API, and a fix also changes the answer shape. Code removes an example that stands only in a recording before the Code Checks, not at the fix limit. The rest of this record still holds.

This is the second step of the move to GPT-6.2 Sol ([0042](0042-the-lesson-moves-to-gpt-6-sol.md), [request](https://127.0.0.1:19173/tasks/160ead84-98d6-425e-82a9-07ff8cd00b6d)). DeepSeek wrote «Конспект», Qwen reviewed it, and a second call collected the lesson words. Now the lesson model does the writing in one call.

**One answer.** It holds the Digest, the lesson words and the flag `noLanguage`. Its shape is `DigestAnswer` in TypeSpec. The word rules stand in the system message of the writer.

**No review.** No Methodologist reads «Конспект». The Code Checks and their fixes ([0043](0043-a-code-fix-writes-only-the-broken-parts.md)) stay. The word list is one more part that a fix can write. An example of a word that stands only in a recording breaks a check. At the fix limit code removes it ([0041](0041-code-checks-formulas-pairs-and-heard-examples.md)).

**Nothing on the studied language.** The writer says so with the flag. Code still looks for words and examples of the draft in the files, and a find keeps the lesson.

**The words.** They go from the answer to the word step of Processing. The word step calls the model only when the answer is gone, as after an app restart.

**The calls.** A writing call and its fixes reason at medium effort. They write a prompt cache for 30 minutes under the id of the Material, so a fix reads the first messages from the cache. A fix adds one user message and changes nothing else.

**No answer stops the lesson.** The lesson shows «Репетитор сейчас недоступен» and «Повторить». «Повторить» uses the stored texts of the files and the stored verdicts.

**Considered options:**

- To keep the review by Qwen. Rejected: it takes more calls and more time before the Learner sees «Конспект».
- To keep the second call for the words. Rejected: the same model reads the same texts twice.

**Consequences:**

- An error of fact that no Code Check finds now reaches the Learner.
- A new «Конспект» has no versions. The versions of old lessons stay in the table of costs.
- The cost step `digest` counts the writing call, and `revise` counts its fixes.
- The evaluation of the Methodologist has no cases of «Конспект» now.
- The child flow and Processing get new versions. Restart recovery builds a new flow for a lesson in progress at the update, so the lesson finishes ([0004](0004-xstate-and-workflows.md)).
