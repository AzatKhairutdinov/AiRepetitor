# «Сделать заново» keeps the new result aside and replaces the old one in one write

A finished lesson stays as the rules of its day wrote it. A Team member can now press «Сделать заново» on an own lesson: the app reads all its files again and writes it anew. The risk is a lesson that is worse, or half old and half new, after a step fails.

**Kept aside.** The new Digest goes to `material.redo_digest`; the old one stays in `material_digest` and stays shown. The word step and the Textbook edit read the new one. The edit puts the new Digest, its changes of the Textbook and the words of the lesson in place in one D1 batch. A retelling has no edit, so the end of the redo puts it in.

**Its own state.** `material.redo_state` moves apart from the status of the Material, which stays `digestReady`. So the lesson keeps its name, date, place in the list and Chat, and everything that reads a finished lesson goes on working.

**The same flow.** A redo is a new run of «Обработка материала» with the same steps. The old saved flow goes, and every read Source goes back to the worker. A failure keeps the old content and offers «Повторить», which goes on from the failed step. Restart recovery continues a redo as it does Processing. A redo posts no progress lines in the Chat.

**What counts as weaker.** A redo fails when a file that was read before cannot be read now, when the word step fails, or when a full «Конспект» would become «Нет конспекта» or «Только пересказ».

**Considered options:**

- To copy the lesson into a new Material and swap the two. Rejected: the Chat, the links, the dates and the progress of words are tied to the Material.
- To overwrite the Digest at once, as a first Processing does. Rejected: a later failure would leave a new Digest beside an old Textbook.

**Related:** [0004](0004-xstate-and-workflows.md), [0033](0033-a-word-step-takes-the-words-of-a-lesson.md).

**Consequences:**

- A redo costs the model calls of a whole Processing and the reading of every file.
- The words of the lesson follow the new version ([0035](0035-the-words-of-a-lesson-follow-its-redo.md)). For parts of «Учебник» see [0036](0036-a-redo-writes-each-entry-again-or-drops-it.md).
- A redo needs every original file. It is refused when one is deleted, and the originals are kept while it runs.
- The flows of «Обработка материала» and of reading a Source have new versions.
