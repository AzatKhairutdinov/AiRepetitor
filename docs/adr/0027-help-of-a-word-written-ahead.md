# The model writes the hint of a word ahead

A hint of a word must lead by meaning, and code cannot write such a text from the data of «Словарь». So the model writes two kinds of text ahead: a description of each word in the learned language with its Russian, and a Russian question about each sentence with the word. «Подсказка» only reads them. It calls no model, so it opens at once and costs a session nothing.

**Who writes and who checks.** The Tutor writes (`content/tutor/exercises.md`). Code refuses a text that gives the answer away or is too long. The Methodologist reviews the rest (`content/methodologist/exercises.md`). A refused text is written once more.

**When.** A request of the app starts the job of one-time jobs when a word has no description or a sentence has no question. So words that are already in «Словарь» get their texts too. One durable step takes up to 20 words of one Profile, with one call of each model.

**Storage.** The texts are rows of `word_task` of the kinds `description` and `question`, so no migration is needed. A good text stays as long as the word, also after a change of the instructions. A text refused twice gets an empty row. The job leaves it until the instructions change.

**Cost.** A Material that gave a word of the call pays. A session pays nothing, so its limit does not change.

**Failure.** A call with no answer stores nothing. The job tries a word at most three times after each start of the app. Until a word has its texts, the hint is the one that code builds: a sentence with a blank in place of the word, or its topic.

**Considered options:**

- To write the text when the Learner asks for a hint. Rejected: the Learner waits, the session pays, and a failure leaves no hint.
- To write the texts while the app processes a Material. Rejected: words that are already in «Словарь» get nothing, and a failure needs its own retry.
- To write the texts again after each change of the instructions. Rejected: every change then costs money for all words.

**Consequences:**

- A description can be weak. No person reads it.
- A new word has no description for a short time.
- The job knows the languages of the Trainer: es, sr, en, de, fr, it. A new language must join this list.
