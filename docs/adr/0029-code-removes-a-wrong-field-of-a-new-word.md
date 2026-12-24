# Code removes a wrong article, preposition or example from a new word

A model sometimes writes a wrong field for a word of «Словарь»: an article before a verb, a preposition that the lesson does not give, an example without the word. Code now removes such a field before the app saves the word. The word and its translation stay.

**Where.** `wordFields.ts` holds the rules. They run when the app reads the answer of the Tutor, so the Code Checks and the Methodologist read clean words. They run again at the save, for an edit that the model wrote before the release. The move of old Topics into «Словарь» runs the same rules.

**Which languages.** Spanish, Serbian, English, German, French and Italian. A word of another language keeps its three fields.

**Article.** It stays when it is a real article of the language and the word is a noun. A Serbian word has none.

**Preposition.** A noun has none. A word that already holds it, such as «encima de», has none. Another word keeps it only when the word list, a rule or a table of the lesson notes has the word directly before it. Examples do not count: «He visitado a Ana» does not show that «visitar» takes «a».

**Example.** It stays when it holds the word or a form of it. A form begins with the same three or more letters and differs by an ending of at most three letters.

**The part of speech.** The Tutor now names it for each word. The rules read it, and the app does not store it.

**Why code removes and does not ask for a rewrite.** A rewrite costs one more call of the model, and the new answer can be wrong again. A word with an empty field is still correct. A word with a wrong field teaches a mistake.

**Considered options:**

- A Code Check that sends the edit back to the Tutor. Rejected: the reason above.
- To rely on the Methodologist. Rejected: a model can miss the fault, and the move of old Topics has no review.
- A dictionary or a morphology library for each language. Rejected: a new dependency and a large bundle for a Worker.

**Related:** [0027](0027-add-the-correct-part-of-a-textbook-edit.md) also removes a wrong field in code, after a review.

**Consequences:**

- The rules are simple and can remove a correct field. A verb that changes its stem loses its example: «Sueño con Roma» for «soñar».
- The move of an old Topic reads the lesson notes only. A preposition that only the Topic gives is removed.
- A correct preposition that the lesson gives only in an example is removed.
- The words saved before the rules are fixed once, by a one-time job (below).

**The saved words.** The job applies the same rules to every saved word, with the lesson notes of the Materials that gave it, and calls no model. It empties only a wrong field and keeps the row, so the training progress stays. A saved word has no part of speech, so the article list alone decides its article: a real article on a saved verb stays. The job deletes the description of a word that lost its article and the question about a removed example, and the job of the help writes texts again. A row of the `setting` table marks the job done. A run with a failed batch leaves no mark, and a later run does the job again.
