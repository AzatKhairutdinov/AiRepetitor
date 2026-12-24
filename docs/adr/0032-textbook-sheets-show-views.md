# A new sheet of «Учебник» shows views and no paragraph

A sheet of «Учебник» showed the rule as Russian paragraphs, with a table and examples. «Конспект» already shows each rule as a view (ADR 0031). A new sheet now does the same. An old sheet keeps its look.

**A new sheet has one order.** Scheme, table, examples, exceptions. The sheet (the Entry) has the optional fields `view` and `exceptions`. The `view` is the scheme. A sheet with only a table has a view of kind `table`. A scheme may have the sheet table beside it. The rule text and each Ракурс stand behind «Почему?», closed. Each of them has at most three sentences.

**A sheet with no view is old.** No stored flag and no data change: the absence of `view` says it. A change of an old sheet may add table rows and examples only. The Code Checks refuse a change of its rule text, a view, exceptions, a new table, a new Ракурс and a new «См. также» link. The same lesson may still replace or remove its own Ракурс.

**A change of a new sheet keeps what it has.** It keeps every old table row, fork branch, other form of the view and exception. A sheet still has at most two examples, so a new branch carries its own example. A `simple` table that gets a row stays `simple`: its cells are not captions, and the page does not list its examples again.

**The instructions of the lesson decide.** As for «Конспект», only an edition with the check `maxCaptionWords` asks for views. A lesson of an older edition gets no view and no exceptions, and no sheet check.

**Code builds the fallback.** Only an edit that no review accepted is trimmed (ADR 0027). There, a new sheet with a wrong view gets a `simple` table of its forms and examples. A wrong change of an old view is removed, so the old view stays. A long explanation is cut to three sentences. No model is called, and the Chat gets no new line. A sheet with no example and no form has nothing to show, so it does not go in.

**Exercises read the view.** The prompt of the rule exercises reads the view, the table, the examples and the exceptions. The hash of a rule holds the view and the exceptions only when the sheet has a view. So the saved exercises of an old rule stay.

**Considered options:**

- To redo old sheets as views. Rejected: it is out of scope, and it costs model calls.
- A new model step that draws the view of a sheet. Rejected: the cost of a lesson must not grow.
- One block for the scheme and the table, with no sheet table. Rejected: a sheet may have both.

**Consequences:**

- A wrong view that the Методист does not find reaches the Ученик.
- An old sheet with no table cannot get one. A form that belongs there comes only as an example.
- The page shows no explanation on paper, as «Конспект» does: paper gets the views.
