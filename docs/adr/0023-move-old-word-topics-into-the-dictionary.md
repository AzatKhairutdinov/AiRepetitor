# The app moves the old word Topics of the Textbook into «Словарь» once, by itself

The Textbook had a Section «Лексика по темам». It kept words in rules, tables and examples. «Словарь» now keeps the words of a Profile, so the Section leaves the Textbook. The words that are already there move into «Словарь». No person runs a script, and no database migration does the move.

**Why:** the stored text has no fixed place for a word, a translation or an article. Only a model can read it. A migration cannot call a model. Production changes by itself a few minutes after a merge ([ADR 0009](0009-production-on-the-owners-mac.md)), so the move must start by itself too.

**The job.** The Workflow `OneTimeJobs` runs `convertOldVocabulary`. A request to the app starts it when an old word Topic is stored.

- One old Topic is one question to the Tutor (`content/tutor/vocabulary-move.md`). The answer gives each word with its Entry, translation, article, preposition and a new example.
- The app accepts an answer only if it has words, no empty word, no empty translation and no repeat. If not, the app deletes nothing.
- One D1 batch writes the words and deletes the Topic. So a second run finds nothing to move.
- A word gets the source Materials of its Entry. When the Learner deletes all of them, the word leaves «Словарь».
- A word that «Словарь» already has stays one record. It only gets what it lacks, as with the words of a new Material.
- If the new example is a copy of an example of the Textbook or of a Digest, the app drops the example.
- The cost of the question goes to one Material that gave the Topic.

**Failures.** A failed Topic stays in the database, and the Textbook does not show it. A later run tries it again, at most three times after each start of the app. Every try can cost money, so the Workflow steps have no retries of their own.

**Saved edits.** A Textbook edit can be written before the update and saved after it. It can add an old word Topic, and the job moves that Topic too. It can also name an old Topic or Entry that the app does not show. The app skips that part of the edit.

**Considered options:**

- A migration that copies the table rows. Rejected: it cannot tell a word from the text around it, and it cannot add an article or a preposition.
- To build «Словарь» again from all Digests. Rejected: it costs more, and it can lose words that the Textbook has.
- To move all Topics in one question. Rejected: one bad answer then stops every Topic.

**Consequences:**

- The rules, tables and explanations of «Лексика по темам» are lost. Only the words stay.
- The model can make an error, and no person checks the moved words.
- For a few minutes after the update, the Learner does not see the old words.
- A rollback to an older image does not bring back a moved Topic. Only a restore from a copy does.
- The code of the move has no work when no old word Topic is stored. A later task can remove it.
