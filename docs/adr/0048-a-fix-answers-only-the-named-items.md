# A fix answers only the named items, and code repairs small faults

A fix by the Code Checks sent only the broken parts ([0043](0043-a-code-fix-writes-only-the-broken-parts.md)), but it asked for an answer in the whole shape. Strict mode needs each field of a shape, so the model wrote the whole text again. Code threw most of it away. Now the shape of a fix holds only the named items, and code repairs the faults that need no model ([task](https://127.0.0.1:19173/tasks/87df41ba-9dac-4ccf-bdf4-9458e0300ed8)).

**The call.** The answer shape is a part of the start of the prompt. A new shape on Chat Completions loses the prompt cache. So the writers of «Конспект» and of an edit of «Учебник», and their fixes, use the Responses API of OpenAI. A fix sends the first messages of the writing call with the whole shape as the format. A `configuration_update` item before its one message changes the shape. A provider can refuse that item with HTTP 400. Then the call goes once more without the item, with the narrow shape as its format, and the app writes a log line. `store` is false. The relevance check, the word step and the other models stay on Chat Completions. So a provider set by `LESSON_BASE_URL` must serve `/responses`.

**A fix of «Конспект».** Each violation names its item: `about`, a branch of the map by its block, a block by its id, a word, a topic of words or a lesson word. The shape of the fix has a field only for a kind with a broken item. The names of the items are enums, so no other item fits. Code merges the answer by these names, and each right item stays letter for letter. A fixed word stays in its group, and a topic of words gets a new name. A violation with no one item keeps the whole shape.

**A lesson over the word limit.** The fix names the longest blocks until they hold twice the extra words. It says how many words to cut at least from each. When the blocks hold too little, the fix asks for the whole draft.

**Repair by code.** It runs on each whole draft before the Code Checks: after the writer and after the merge of a fix. A draft with no other fault gets no fix call.

- A lesson word loses an example that stands only in a recording.
- A word note over the caption limit is removed.
- A branch of the map that leads to no block is removed.
- A block that is not on the map gets a branch with its title.
- A repeated block id gets a new id and its own branch.
- A formula that an earlier block has is removed, if the view can be drawn without it.

**A fix of «Учебник».** It follows the same rule with the same call. Its shape holds the lists of the faulted operations and the lists of new operations that a remark can need. For an Entry that the edit left out, these are the list that the remark asks for, `createEntries` and `dropEntries`. In a list where each operation is about an Entry of the Textbook that the remarks name, no other Entry fits. A new id or an unknown id stays free, so the fix can point the operation at another Entry. The merge of the operations does not change.

**Considered options:**

- A narrow shape on Chat Completions. Rejected: the fix reads nothing from the prompt cache.
- The whole shape with a stronger instruction. Rejected: strict mode still needs each field.
- Code that cuts a lesson over the word limit. Rejected: code cannot say which words are important.

**Consequences:**

- A fix cannot repair a fault in an item that no check named.
- A later block that repeats a formula keeps it when its view needs the formula. The fix gets this fault.
- The length of a lesson is one remark for all named blocks. So the flow counts it as one fault when it keeps a draft.
- The flow machines do not change.
