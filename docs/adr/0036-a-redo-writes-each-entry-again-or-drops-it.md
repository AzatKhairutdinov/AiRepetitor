# A redo writes each «Пункт» of the lesson again or drops it

«Сделать заново» ([0034](0034-a-redo-replaces-the-lesson-in-one-write.md)) added to «Учебник» and removed nothing. So a «Пункт» that the new «Конспект» no longer gives stayed, and a new one could stand beside an old one with the same rule.

**Each one is decided.** The edit of a redo must write again or drop (`dropEntries`) every «Пункт» that the lesson gave. A Code Check returns an edit that leaves one out.

**Written again.** A «Пункт» whose rule the lesson gave is written in full by `updateEntries`. It is checked as a new one: an old line, row or look does not bind it. Its id stays, so the progress of the Student in the rule stays. A «Пункт» that has only the «Ракурс» of the lesson can also get just a new «Ракурс».

**What goes.** All «Ракурсы» of the lesson are deleted, and the edit writes the new ones. A dropped «Пункт» also loses the source mark of the lesson. Then a «Пункт» with no «Ракурс» and no source mark is deleted, and a «Тема» with no «Пункт» is deleted. All of this is in the one write of the redo.

**A shared text.** The text of a rule cannot be split by lesson. The Tutor writes it again and keeps what the other lessons gave. Their «Ракурсы» do not change. The list of the lesson's «Пункты» marks each shared one, because another lesson can share a «Пункт» by its source mark alone, with no «Ракурс».

**The trim cannot leave one out.** The trim ([0027](0027-add-the-correct-part-of-a-textbook-edit.md)) removes wrong parts. If it would leave a «Пункт» of the lesson neither written nor dropped, the whole edit is rejected. After the retries the redo fails, the old content stays and «Повторить» runs the step again.

**Considered options:**

- To say "drop" with `removeAngles`. Rejected: a new «Пункт» has no «Ракурс», and the meaning would not be clear.
- To keep the old «Пункт» when the trim removes its new text. Rejected: the redo would end with a «Пункт» that nobody decided about.
- To delete what the lesson gave and add all again. Rejected: the Student would lose the rule progress.

**Related:** [0027](0027-add-the-correct-part-of-a-textbook-edit.md), [0032](0032-textbook-sheets-show-views.md), [0034](0034-a-redo-replaces-the-lesson-in-one-write.md).

**Consequences:**

- One wrong part that the app cannot trim can fail a whole redo.
- A shared rule rests on the Tutor to keep what other lessons gave. The Methodologist and the Code Checks do not prove it.
- The words of the lesson have their own rules ([0035](0035-the-words-of-a-lesson-follow-its-redo.md)).
