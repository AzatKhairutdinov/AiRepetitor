# The app saves and shows no mistakes

> Replaced by [0082](0082-class-practice-follows-the-class-and-keeps-its-mistakes.md) for class learners: the app keeps their mistakes for 60 days. For all other Learners it keeps no list of mistakes. Since [0066](0066-a-homework-keeps-what-the-check-changed.md) a homework keeps the wrong answers of its gaps and the fixes of its own text, inside itself.

The owner does not want the app to save or show mistakes (decision of 2026-12-26, [task](https://127.0.0.1:19173/tasks/4dd40c24-bea2-417f-82ed-8620e9c3d31b)). «Конспект» had a section «Частые ошибки» and a rule view «Было → надо». «Учебник» had the same view.

**New texts.** The contract has no list of mistakes, no view `correction` and no `falseMistakes` ([0045](0045-gpt-6-sol-changes-the-textbook.md)). A mistake in the files, the recording or the homework is written nowhere: the model uses the right form only. The checks of pairs ([0041](0041-code-checks-formulas-pairs-and-heard-examples.md)) are gone.

**Saved data.** Each read of a saved Digest or sheet goes through `scopes/digest/stored.ts`. No lesson is made again, no model is asked and no row is written only to clean it.

- The list of mistakes is left out.
- A view «Было → надо» becomes a simple table: the examples of the rule, then each right phrase of the pairs that no example has, with no translation.
- A sentence of an explanation or of an exception that quotes a saved wrong phrase is left out. Capitals and accents count. A wrong phrase inside its right one does not count. A phrase that the examples or tables of the lesson use as correct does not count.
- A sentence ends at `.`, `!`, `?` or `…` before a space and a capital letter, «, ¿ or ¡. The period of one Russian letter does not end it either, so «т. е.» stays whole.

**A sheet** takes its wrong phrases from its own old view and from the saved Digests of the lessons of the Profile. When a change of «Учебник» saves a cleaned sheet, it saves the cut explanation too. A cleaned view or rule changes the hash of the sheet, so «Тренажёр» writes new exercises for it.

**Considered options:**

- To rewrite the stored rows once. Rejected: a wrong cut could not be undone, and a lesson in progress would still write the old fields.
- To make each saved lesson again. Rejected: the cost, and a lesson would change.

**Consequences:**

- When a lesson is deleted or made again, its pairs no longer cut the sentences of a sheet that no change has saved since.
- A cut of a Ракурс alone gives no new exercises: exercises do not read it.
- The old pairs stay in the database. The readers and the matching in `scopes/digest/pairs.ts` stay as long as such data does.
