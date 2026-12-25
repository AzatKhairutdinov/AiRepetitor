# The words of a lesson in «Словарь» follow its redo

«Сделать заново» ([0034](0034-a-redo-replaces-the-lesson-in-one-write.md)) added the new words and kept all old ones. So «Словарь» kept old translations and the words that the new version does not give. The Ученик may already use some of those words, so the redo cannot just remove them and add the new ones.

**One record stays one record.** A word that the new version gives again keeps its id. So its Topic, progress and «Уже знаю» stay.

**A word of this lesson only takes the new fields.** The translation, article, preposition, example and «я» form are replaced, not joined. When the article or the example changes, the app drops the help written from the old one. A word that other lessons also gave is added to, as in a first Processing.

**A word that the new version lacks goes only when nothing holds it.** It stays when another lesson gave it, when it has an answer or a level in «Тренажёр», when it is marked «Уже знаю», or when the Ученик moved it by hand. A word that stays only for the last three reasons keeps this lesson as its source, so deleting the lesson still removes it. A word of other lessons forgets this lesson.

**A hand move is now recorded.** `dictionary_word.topic_before_move` holds the title of the Topic before the first hand move. A move back to that title empties it, so «Отменить» leaves no mark. The one-time sort of older Topics does not set it.

**One write.** The word changes are in the batch of the Textbook edit, so a failed redo keeps the old words.

**Considered options:**

- To remove the words of the lesson and add the new ones. Rejected: the progress and the choices of the Ученик would be lost.
- To store the id of the old Topic. Rejected: an empty Topic can be deleted and made again with another id, and the screen shows two Topics with one title as one.
- A yes-or-no mark of a move. Rejected: it cannot tell that a word is back in its old Topic.

**Consequences:**

- Moves made before this change are not recorded. A redo can remove such a word if nothing else holds it.
- A translation of an older version that the new one does not repeat is lost for a word of one lesson.
