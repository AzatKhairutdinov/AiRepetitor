# A new lesson shows each rule as a view beside the rule text

A rule of «Конспект» was a few Russian paragraphs, at times with a table. A new lesson shows each rule as a table with examples. A marker shows the point of each example. The explanation stands behind «Почему?», closed. The page shows no Russian paragraph.

**The view stands beside the rule text.** A block of the lesson has the optional field `view`. It has a kind and the parts that the kind needs. The rule text stays in `rules`: the page shows it behind «Почему?». The Chat, the Методист, the exercises and «Учебник» read the same text as before.

**Two kinds of table.** The Tutor writes a `table`. Code makes a `simple` table when a view stays wrong. A later kind adds a value to `kind` and its own parts.

**Short lines of a retelling.** A retelling («Только пересказ») teaches no rule. Code makes a view of kind `lines` from the text of each block and leaves `rules` empty. A line has at most six words: code splits a longer one at punctuation first and between words next. It adds no model call and no check round. Old retellings have no view and look as before. A lesson of an older edition that is retold now reads the retelling rule of its edition and gets no short lines.

**The instructions of the lesson decide.** A lesson keeps the Playbook edition it started with (ADR 0005). Only an edition with the check `maxCaptionWords` asks for views. A lesson of an older edition gets no view checks and looks as before. Saved lessons do not change.

**Code checks each view.** A view is wrong when it is missing or when its table has no example. It is wrong when a Russian caption of the table has more than six words. A word note has the same limit. The explanation has at most three sentences, and each example has a marked part. The Code Checks send each fault back to the Tutor. The Методист checks each table as a part of the lesson.

**Code builds the fallback.** Before the save, a view is wrong when a Code Check still faults it, or the last report quotes its table. Code makes a simple table of the marked forms, the examples and their translations. It calls no model and adds no step to the flow, so `MATERIAL_DIGEST_VERSION` stays. The Chat gets no new line.

**The marker is in the example.** `marked` holds parts of `target`, letter for letter. A part that is a word is marked at each place where it is a word. Another part, such as an ending, must stand in the example once. If it stands there more than once, the Code Checks send it back, and the page puts no marker for it. So a lesson with views saves an empty list of main phrases.

**Considered options:**

- To put the view in place of the rule text. Rejected: the Chat, the exercises and «Учебник» read that text.
- One shape for each kind of view. Rejected: one object with a kind and optional parts is enough for the strict schema of the model.
- To ask the model once more for a wrong view. Rejected: the cost of a lesson must not grow.
- A state of the flow for the fallback. Rejected: the step calls no model, and a new shape refuses the saved flows.

**Consequences:**

- A wrong table that the Методист does not find reaches the Ученик.
- An example with no marked part, or with a part that names no one place, shows with no marker after the fixes.
- A lesson with views keeps «О чём материал», «Карта материала» and the notes of mistakes in its data. The page does not show them.
