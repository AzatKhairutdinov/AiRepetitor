# The app writes a checked example for each passed tense

A card of a passed tense in the window «Спряжение» shows one short sentence with the verb form marked, and its Russian translation ([task](https://127.0.0.1:19173/tasks/ec834585-8355-46a5-97ec-b3d4ecf33adb)). The request decided which cards get one: a table by person shows examples on passed tenses only (ADR 0049), and a row of forms shows one on each card. Only the Spanish window exists now.

**A job writes it ahead.** One background job finds the cards of passed tenses with no example. The window only reads.

**Three checks.** The Tutor writes the sentence and the translation. No model writes a form of the table. Code looks for a form of the tense from the table as a whole word. The Methodologist checks the sentence and the translation. The app saves an example only when all of this passes.

**Saved with the table.** `verb_form.examples` holds the examples by tense, so all Learners of the table share them. The Tutor gets the verb, its translation and the forms, and no text of a lesson.

**Checked again at each read.** The window marks the form that code finds in the sentence. A table that is built again can have other forms. Its old sentence is then not shown, and the job writes a new one.

**Cost.** One question to each model covers many cards of one Profile. A Material of that Profile pays for it. The job tries a card at most three times after each start of the app.

**Considered options:**

- Write the example when the Learner opens the window. Rejected: the Learner would wait, and the example must be ready before.
- One example for each Learner. Rejected: the same sentence fits all Learners of a table, and each call costs money.

**Consequences:**

- A card has no example for some minutes after its tense becomes passed.
- A card whose examples fail the checks stays with none until the app starts again.
- A wrong sentence that passes the checks stays while its form stays in the table.
