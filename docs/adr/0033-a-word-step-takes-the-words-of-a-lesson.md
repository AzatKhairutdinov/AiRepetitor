# A step of its own takes the words of a lesson into «Словарь»

The Textbook edit gave «Словарь» its words, and it took them from the Digest only. Words that the lesson had and the Digest left out were lost, above all verbs. Now a word step of its own collects the words.

**Where.** `lessonWords.ts` holds the step. It runs after the Digest is shown and before the Textbook edit. The Tutor reads the Digest and the Source texts and lists the words. The Methodologist reads the list once and refuses a wrong word or a wrong field; nothing is written again. The words go into the Dictionary in the same D1 batch as the Textbook edit. The edit has no words any more.

**Which words.** All verbs of the lesson; words the teacher translated, explained or wrote; words the Learner asked about or said with a mistake; words of the topic and ready phrases; the words of the Digest list. Not the simplest verbs, grammar terms, names, cities, chatter or garbled words.

**The simplest verbs.** A list for each language in `basicVerbs.ts`. The Tutor gets the list, and code drops a verb of it.

**The fields.** The rules of [0029](0029-code-removes-a-wrong-field-of-a-new-word.md) run on each word. The preposition may also stand in a Source text. An example stays only when the Digest or a Source text has it word for word, and it holds the word, its «я» form or the form that the Tutor found in it. So the example of an irregular verb stays. The «я» form comes with the word; the job of the forms checks a verb whose form is missing or does not fit.

**Words that no Digest lists.** `dictionary_word.extra` marks them. They get hints as other words do, and «Тренажёр» draws no picture of them, so they never come in «Выберите картинку». The mark goes when the Digest of a later lesson lists the word.

**When the step fails.** After the retries of a model call, the words of the Digest list go into the Dictionary and the Textbook edit goes on. Then the flow waits in `wordsFailed`: the Material keeps `words_error`, the Chat says it, and «Повторить» runs the word step only.

**Considered options:**

- More words in the answer of the Textbook edit. Rejected: that call is already large, its review and rewrites would cost more, and a failure of the words would stop the Textbook.
- To add the words to the Digest list. Rejected: the Digest and its look would change.
- A review loop with rewrites, as for the edit. Rejected: the cost, and a word left out teaches no mistake.

**Related:** [0029](0029-code-removes-a-wrong-field-of-a-new-word.md), [0030](0030-pictures-of-meanings-drawn-ahead.md).

**Consequences:**

- A lesson has two more model calls, one of the Tutor and one of the Methodologist.
- Lessons that are done are not read again.
- The flow of «Обработка материала» has a new version.
