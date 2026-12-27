# A topic of a lesson stands in two columns

A topic of «Конспект» was one narrow column: the rule, its examples, then «Почему?». The right half of the page was almost empty. On a wide sheet a topic now has two columns: the heading and the view of the rule on the left, the examples with «Почему?» under them on the right ([task](https://127.0.0.1:19173/tasks/7adecb7f-4fa4-4bce-9265-d1db8593f1df)). The Ученик reads a rule and its examples together, and the lesson is shorter. An older lesson has its paragraphs and table on the left. A retelling stays one narrow column, and «Учебник» does not change.

**The sheet decides, not the window.** The two parts are flex items that wrap. They stand one under the other when the sheet is narrow, and also when a table is too wide for half of it. Then the table takes the whole width, and no word in it breaks. Two columns start at a sheet width of 42rem, from which the cells of a table keep their words whole.

**The examples of a fork are in the list.** [ADR 0031](0031-a-rule-view-beside-the-rule-text.md) put the example of a branch in its box. «Конспект» now lists every example on the right, on every width, and the fork does not show a listed sentence again. A sentence that is no example stays in its branch. The data and the Code Checks do not change, and «Учебник» still shows the example in the branch.

**Only «Конспект» takes the new looks.** Each one is a variant of a shared part, and the default does not change: the translation on its own line with no arrow, the fork and the scale that follow their own width, the small picture, and the word lists in columns.

**Considered options:**

- To choose the columns by the width of the window. Rejected: «Содержание» takes a part of the window, and paper has no window.
- A grid with two fixed columns. Rejected: a wide table would be squeezed, or would push the examples out of the sheet.

**Consequences:**

- Ready lessons get the new look at once, with no new processing.
- The page order stays heading, view, examples, «Почему?», so the narrow screen and the screen reader keep it.
