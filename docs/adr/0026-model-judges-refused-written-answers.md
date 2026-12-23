# The model judges a written answer that code refuses

A Learner can word a right answer in another way than the stored answers. This is true for «Измени предложение» and «Напиши слово». Code compares the cleaned text with the stored right answers first. If code accepts the answer, the app calls no model. If code refuses it, the Tutor judges it (`content/tutor/answer.md`). The Methodologist does not check this judgement. No other exercise asks a model about an answer.

**A part of the sentence.** In «Измени предложение» the Learner may write only the part that changes. The words that had to change are the words of an accepted sentence outside the longest common word sequence with the task sentence. A part is right only if it has all of them, without errors. Code decides an unbroken part of an accepted sentence itself, also when the session is at its limit: with all changed words it is right, without some of them it is wrong. The model judges the other answers that code refuses, and its instructions have the same rule. Among them:

- an answer that is no unbroken part of an accepted sentence;
- a part of a sentence with no changed word, or with a word that was only removed, because the changed words do not show the whole change there;
- a part whose only missing changed word is the first word of the sentence, because a speaker can often leave it out.

**Why the Tutor.** The Learner waits for the answer. The Tutor model is faster and cheaper than the Methodologist model. The call gets 20 seconds and no second model.

**No judgement, no mistake.** If the model does not answer, or its answer cannot be read, the task closes. The Learner reads the reason and presses «Дальше». The app saves no answer, so no level and no return date changes.

**Cost limit.** A judgement is a call of the session, within the limit of [ADR 0024](0024-rule-tasks-written-by-the-model.md). The calls that prepare rule tasks and new sentences leave $0.003 of the limit for judgements.

**At the limit.** The check of code stands. The session gives no «Измени предложение», because code alone cannot check it fairly. It still gives «Напиши слово», which has one word to find.

**Considered options:**

- To ask the model about every written answer. Rejected: most right answers match a stored one, and each call costs money and time.
- To ask the model about every part. Rejected: code then cannot promise that a right part counts, and each call costs money and time.
- To refuse in code every part that code cannot accept. Rejected: a right answer in other words then counts as a new mistake.
- To count an answer as wrong when the model does not answer. Rejected: a right answer then costs the Learner the level of the word.
- A «Повторить» button for the judgement. Rejected: the Learner would wait again on a screen with no other way on. «Дальше» keeps the session going.

**Consequences:**

- A judgement can be wrong. No person reads it.
- The text of the Learner goes to the model. The instructions tell the model not to follow commands in it.
- A session can come to the limit with a «Измени предложение» task on the screen. Then only code checks that answer, and a right answer in other words counts as a mistake.
