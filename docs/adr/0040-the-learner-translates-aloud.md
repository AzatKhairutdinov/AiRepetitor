# The Learner translates aloud in «Переведите вслух»

«Повторите вслух» showed the phrase in the learned language, so the Learner only read it out. Now «Переведите вслух» takes its place: the screen shows the phrase in Russian, and the Learner says it in the learned language. This replaces the phrase and check parts of [0037](0037-say-it-aloud-checked-by-code.md). Its other parts stay: the turns, the recognition, practice only, voice off and the cost of speech.

**The phrase.** A lesson example of 8 words or fewer that has its Russian, else the word of «Словарь» with its article. A word marked «Знаю» is not asked. The browser gets the Russian only. The phrase stays in the stored task, and it comes with the verdict.

**Code first.** Code accepts the answer with no model call when the heard text has every word of the lesson phrase in order and no other word (`spoken.ts`). Capitals, punctuation, numbers and the two scripts of Serbian are read as before. Where the task asks one word, another word of «Словарь» with the same translation counts too, as in «Напиши слово».

**Else the model judges.** The Tutor's model gets the Russian, the lesson phrase and the heard text (`content/tutor/translate.md`). Only the meaning counts. A wrong article or verb form does not fail. Person, negation, number and time are part of the meaning. After a wrong answer the Learner gets one Russian line that says what was wrong. After each answer they see the lesson phrase.

**No judgement, no mistake.** The session gives the task only when its limit can still pay one judgement, else a word task. If the model does not answer, nothing counts and the Learner gets the reason, as in [0026](0026-model-judges-refused-written-answers.md).

**Hint.** It is the hint of «Напиши слово» ([0039](0039-a-hint-names-a-same-root-word.md)): the same-root word, the article and the preposition. It never shows the phrase, and it does not say its meaning again. With no same-root word the task has no hint. «Показать ответ» shows the phrase. So the descriptions serve «Найдите пары» only.

**A task from before.** A stored task of «Повторите вслух» with no answer has no Russian to show. A new task takes its place, and nothing counts.

**Considered options:**

- The check by code only, as in 0037. Rejected: a phrase has many right translations, and code cannot see that two texts mean the same.
- The model judges every answer. Rejected: the lesson phrase said exactly needs no judgement, and each call costs money and time.
- To mark the words of the lesson phrase as heard or not. Rejected: there is more than one right answer.

**Consequences:**

- A judgement is a paid call inside the limit of the session. The cost screen of the Team shows it under `judgeTranslation`.
- A recognition error can make a right answer wrong. The Learner reads the heard text first and can say it again. The judge is told to accept a small error.
- A lesson example with no Russian is not asked. The word is.
