# The model writes new sentences only for a word with no other task

A Learner with a small dictionary gets the same tasks again and again. Code cannot write a new sentence, so the Tutor writes it. The rules of ADR 0024 stay: a doubtful sentence is not shown, good ones are kept, the Learner does not wait, and AI work of one session costs at most $0.035.

**What "no other task" means.** A task of a word is its exercise and, for «Пропуск в предложении» and «Собери предложение», its sentence. The session remembers the tasks that it gave. A word has no other task when each exercise that fits its level, with its example and with each stored sentence, was given in this session. When code would give a task again, it first looks for another one in all exercises, also those of another step.

**When the model is asked.** Code asks as soon as it gives the last new task of a word, so the sentence can be ready when the word comes back. One call of the Tutor writes three sentences for one word, and one call of the Methodologist reviews them. The session asks for a word again only after more sentences are stored for it. So a call that gave nothing is not paid for twice. Code asks for nothing when the session has too little money for both calls.

**What is stored.** `word_task` stores the sentence and its Russian, not a task: code makes both exercises from them. A row has a hash of the word (its text, article, preposition and translation) and the edition of the instructions. A changed word or changed instructions get new sentences.

**The Learner does not wait.** The request for the next task answers with a task that code has. The two calls run after the answer (`waitUntil`).

**Considered options:**

- To write sentences for all words when the session starts, as for rule tasks. Rejected: it pays for words that still have other tasks.
- To ask only when a task would come again. Rejected: the Learner then gets the same wording once more while the model works.
- A separate request of the web app, as for rule tasks. Rejected: only the server knows when a word has no other task.

**Consequences:**

- On Cloudflare, the work after an answer has a time limit of about 30 seconds. A call that is cut keeps its reserved cost and gives no sentence.
- The sentence must hold the word in the form of the Dictionary. So a verb comes in its initial form only.
- A wrong sentence can still pass both checks. No person reads the sentences.
