# A fix by the Code Checks writes only the broken parts

> Since [0046](0046-the-app-keeps-no-mistakes.md) a Digest has no part «Частые ошибки». The rest of this record still holds.
>
> Since [0047](0047-a-fix-answers-only-the-named-items.md) the answer of a fix has a narrow shape that holds only the named items, not the same schema. A part is one item: a branch of the map, a block, a word or a topic of words. A broken map no longer goes with the list of all blocks. Code repairs some faults with no fix.

A failed Code Check made the Tutor write the whole Digest or the whole Textbook edit again. A fix could break a part that was right. Now the Tutor writes only the broken parts, and code takes only those. A revision by the Methodologist's report still writes the whole text.

**The call.** A fix call is the first messages of the writing call and one more user message. That message holds a short instruction, the remarks and the broken parts. The answer has the same schema. The standards block «Правка чужого текста» stands in that message. «База» and the packs are already in the system message.

**Parts of a Digest.** `about`, the map, «Частые ошибки», the words and each block by its id. A violation with no one part, such as the length of the Digest, sends the whole draft. A fix never changes a part that is not broken. A broken map goes with the id and title of every block, so the fix can name each one. An empty list of words in the answer is not taken.

**Parts of a Textbook edit.** Its operations. A fix may change the `ref` of a new Topic or Пункт. So the operations that point to a broken one go with it, and the message names the refs that stay taken. An answer replaces the broken operation with the same ref or Entry, or joins its list. A broken operation with no answer is removed.

**At the fix limit.** A text gets at most 2 fixes, as before. The flow keeps the draft with the fewest violations, and the later one on a tie. The fallbacks then apply to it: a wrong rule view becomes the simple table ([0032](0032-textbook-sheets-show-views.md)), and a wrong part of the edit is removed ([0027](0027-add-the-correct-part-of-a-textbook-edit.md)).

**Considered options:**

- To ask for the whole text and take only the broken parts. Rejected: the model writes, and the Learner waits for, text that code throws away.
- To keep the last draft. Rejected: a later fix can bring more errors.
- To accept an answer only for the sent operations. Rejected: the fix of a repeated new Пункт is an update of the old one.

**Consequences:**

- A fix cannot repair an error that the Code Checks see in another part.
- The child flows and Processing get new versions. Restart recovery builds a new flow for a lesson in progress at the update, so the lesson finishes ([0004](0004-xstate-and-workflows.md)).
