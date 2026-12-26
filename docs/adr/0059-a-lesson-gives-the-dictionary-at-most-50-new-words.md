# A lesson gives «Словарь» at most 50 new words, and «Слова» shows them

A lesson gave «Словарь» every verb and many more words, more than a Learner can train. «Слова» of «Конспект» was a second list that the writer made, and it did not match the words in «Словарь» ([task](https://127.0.0.1:19173/tasks/b296e338-c898-4957-849e-ade66a6a3ee4)).

**One list.** The writer answers one list of lesson words, the most important first, and no «Слова» list. Code removes what breaks a rule, drops the known words and doubles, and keeps the first 50. It does not fill a short list up. «Слова» is built from the kept words: the article and the word, without the preposition.

**A fix of a word** ([0048](0048-a-fix-answers-only-the-named-items.md)). A check names a word or a topic of «Слова». The fix answers that item, and code writes it into the lesson word too, because «Слова» is built from the lesson words. A note that is too long is removed from both.

**The word rules** (`content/tutor/words.md`) set the order: the words of the teacher, the lesson files and the homework; useful verbs; topic words and ready phrases; words that the Learner asked about or said wrongly. They leave out small talk, rare words, a second word for one thing and more. This replaces the rule of [0033](0033-a-word-step-takes-the-words-of-a-lesson.md) to take all verbs of the lesson.

**A new word and a known word.** A word of «Словарь» is new to a lesson only when the lesson gave it and no lesson uploaded before it has it. All other words of «Словарь» are known. A known word takes no place among the 50 and keeps its translation. The writer reads the known words and only names those the lesson uses. The lesson is marked on such a word only when a lesson uploaded before it has the word.

Because the writer writes no entry for a known word, a later lesson gives it no field and no Topic. So a known word in «Разобрать» stays there. This replaces that part of [0031](0031-fixed-topics-of-the-dictionary.md).

**The write.** The words and «Слова» go into the database in one D1 batch: with the Textbook edit, or alone after a failed word step. The save reads «Словарь» just before the write, so a word that another lesson gave meanwhile is known, not new. The open lesson reads «Конспект» again when the save ends.

**«Сделать заново»** brings a lesson down to its new words. A word that the Learner trained, marked or moved stays, even above 50.

**When the answer of the writer is lost,** as after an app restart, the word step takes only the words of the stored «Слова» list and asks the lesson model for their fields.

**Considered options:**

- To let the model write «Слова» and the lesson words as two lists. Rejected: the two lists differ, and code cannot make one list from them.
- To let the model count to 50. Rejected: it does not keep the number. Code cuts.
- To send no known words to the model. Rejected: they would take places among its first words, and it could write a near copy of one.

**Consequences:**

- A lesson that is done keeps its words and its «Слова» until «Сделать заново».
- The request of the writer grows with «Словарь», because it holds the known words.
- All new words of a lesson stand in «Слова», so none is marked `extra`: «Тренажёр» may draw a picture of each.
- A fix of a whole Digest keeps the lesson words, so a Digest that is too long never loses words of «Словарь». «Слова» still counts in the 1200 words.
- The flows of «Обработка материала» and of its Digest have new versions.
