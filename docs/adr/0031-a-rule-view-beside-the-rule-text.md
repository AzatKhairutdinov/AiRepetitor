# A new lesson shows each rule as a view beside the rule text

> Since [0046](0046-the-app-keeps-no-mistakes.md) there is no view `correction`, and a Digest keeps no notes of mistakes. The rest of this record still holds.
>
> Since [0063](0063-a-topic-of-a-lesson-stands-in-two-columns.md) «Конспект» lists the examples of a fork beside it, not in its branches. «Учебник» keeps them in the branches.

A rule of «Конспект» was a few Russian paragraphs, at times with a table. A new lesson shows each rule as a view with examples. A marker shows the point of each example. The explanation stands behind «Почему?», closed. The page shows no Russian paragraph.

**The view stands beside the rule text.** A block of the lesson has the optional field `view`. It has a kind and the parts that the kind needs. The rule text stays in `rules`: the page shows it behind «Почему?». The Chat, the Методист, the exercises and «Учебник» read the same text as before.

**One kind for each type of rule.** The Tutor picks it; the app draws it from data.

| The rule is about          | Kind         | Parts                                              |
| -------------------------- | ------------ | -------------------------------------------------- |
| A choice between forms     | `fork`       | A question; branches with a form and an example    |
| Conjugation, forms         | `table`      | Columns and rows; it may carry formulas too        |
| How to build a phrase      | `formula`    | Parts joined by «+», and what they make            |
| A place or a direction     | `picture`    | For each word a place of the drawing and a caption |
| «More often», «less often» | `scale`      | Steps, from the most to the least                  |
| A common mistake           | `correction` | Pairs of a wrong phrase and a right one            |

The Tutor writes these six. Code makes a `simple` table when a view stays wrong. A later kind adds a value to `kind` and its own parts. Code removes the parts of the other kinds from a view that can be drawn.

**A picture is data, not a drawing of the model.** Each part names a place: «on», «under», «towards» and so on. The app has one small drawing for each place. It also builds the description for a screen reader from the words, the captions and the places, so the description is always there and always fits the drawing.

**A fork shows an example of the rule in its branch.** The branch names the example by its `target`. The box shows it with its marker and its translation, and the list under the fork does not show it again. The Code Checks send back a branch that names another sentence. If the fixes leave it, the fork stays, and the branch shows the sentence with no translation.

**Short lines of a retelling.** A retelling («Только пересказ») teaches no rule. Code makes a view of kind `lines` from the text of each block and leaves `rules` empty. A line has at most six words: code splits a longer one at punctuation first and between words next. It adds no model call and no check round. Old retellings have no view and look as before. A lesson of an older edition that is retold now reads the retelling rule of its edition and gets no short lines.

**The instructions of the lesson decide.** A lesson keeps the Playbook edition it started with (ADR 0005). Only an edition with the check `maxCaptionWords` asks for views. A lesson of an older edition gets no view checks and looks as before. Saved lessons do not change.

**Code checks each view.** A view is wrong when it is missing or when its parts are not enough to draw it. Only a picture may have no example. A view is wrong when a Russian caption of it has more than six words. A word note has the same limit. The explanation has at most three sentences, and each example has a marked part. The Code Checks send each fault back to the Tutor. The Методист checks that each view is true. The Методист does not judge the choice of the kind, so a true view does not become a table for it.

**Code builds the fallback.** Before the save, a view is wrong when a Code Check still faults it, or the last report quotes its text. Code makes a simple table of the marked forms, the examples and their translations. With no example it takes the forms of the view, but not from a view that the report quotes. It calls no model and adds no step to the flow, so `MATERIAL_DIGEST_VERSION` stays. The Chat gets no new line.

**The marker is in the example.** `marked` holds parts of `target`, letter for letter. A part that is a word is marked at each place where it is a word. Another part, such as an ending, must stand in the example once. If it stands there more than once, the Code Checks send it back, and the page puts no marker for it. So a lesson with views saves an empty list of main phrases.

**Considered options:**

- To put the view in place of the rule text. Rejected: the Chat, the exercises and «Учебник» read that text.
- One shape for each kind of view. Rejected: one object with a kind and optional parts is enough for the strict schema of the model.
- To ask the model once more for a wrong view. Rejected: the cost of a lesson must not grow.
- A state of the flow for the fallback. Rejected: the step calls no model, and a new shape refuses the saved flows.

**Consequences:**

- A wrong view that the Методист does not find reaches the Ученик.
- An example with no marked part, or with a part that names no one place, shows with no marker after the fixes.
- A lesson with views keeps «О чём материал», «Карта материала» and the notes of mistakes in its data. The page does not show them.
