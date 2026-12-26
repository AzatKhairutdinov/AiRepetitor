# A hint names a same-root word

«Слово из букв», «Напиши слово» and «Пропуск в предложении» show the Russian of a word and ask for the word. A description of the word said its meaning once more, and the Russian on the screen says it already. A word with the same root helps to recall the form. So the hint of these tasks names such a word: a simpler word of the learned language, else a Russian or English one.

**How a link is found.** The Tutor names, for each word, up to two simpler words of the learned language and one Russian or English word (`content/tutor/exercises.md`). Code refuses a name that is not one word of its language, or that is almost the same as the answer: at most 3 letters in 10 differ. A Russian name is compared in Latin letters, so «лампа» never goes with `lámpara`. The Methodologist confirms that the link is real and that the word is common (`content/methodologist/exercises.md`). One link is kept: a simpler word that «Словарь» holds, else the first simpler word, else the Russian or English one. A doubtful link is not shown.

**When.** The job of ADR 0028 asks for the link together with the texts of the word, in the same calls. A word that is already in «Словарь» and has its texts is asked for the link only.

**Storage.** A link is a row of `word_task` of the kind `link`, so no migration is needed. A word with no good link gets an empty row, also when the instructions change later. So the model is never asked about this word again. A call with no answer stores nothing, as in ADR 0028.

**No link, no hint.** The task says so (`noHint`). The screen has no «Показать подсказку» and offers «Показать ответ» at once, which counts as a mistake. «Собери предложение» has no hint: each of its words is a part of the answer. A new word has no hint until the job prepares its link.

**What it replaces in ADR 0028.** In these three tasks the hint is no longer the description of the word, and «Собери предложение» no longer shows the question about its sentence. There is no fallback to a sentence with a blank or to the topic in these four tasks. The descriptions still serve «Найдите пары» and «Повторите вслух». The job still writes the questions about sentences, but no screen shows them now.

**Cost.** A Material that gave a word of the call pays, as in ADR 0028. A session pays nothing.

**Considered options:**

- To fall back to the description when there is no link. Rejected: it repeats the Russian that is on the screen.
- To take the links from a dictionary of word families. Rejected: there is no such source for all the languages of the Trainer.
- To trust the model with no check by code. Rejected: a name like «такси» for `taxi` gives the answer away.

**Consequences:**

- Most words have no link, so these tasks often have no hint.
- The check of near copies compares letters, not sounds. The Methodologist catches what it misses.
