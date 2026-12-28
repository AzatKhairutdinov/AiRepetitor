# Local variants follow one protocol

Lesson 6 told the Learner that «estoy de pie» was not needed, because the teacher says «estoy parado» for «стою». Both phrases are right: they are used in different places. The product owner approved a protocol for such cases in the request of 2026-12-27 ([task](https://127.0.0.1:19173/tasks/e1e4a4df-b344-49dd-ae87-659efbcd8f75)). The app follows it in everything it writes or judges.

| Case                                                      | What the Ученик sees                                   |
| --------------------------------------------------------- | ------------------------------------------------------ |
| The material has a local variant                          | The local and the common one, each with where used     |
| The teacher made a slip, or the recording was heard wrong | Only the right version                                 |
| It is not clear who is right                              | The teacher's phrase with «уточните у преподавателя»   |
| Always                                                    | The app never calls a right phrase wrong or not needed |

The main variant of Spanish is that of Spain. English, Serbian, French and German have no main variant yet: a local word gets its place label, and nothing is called wrong. An answer in a right local variant is not a mistake.

**One shared text, added by code.** The protocol is `content/tutor/variants.md`. `withVariants` of the playbook scope puts it after each instruction that writes or judges the learned language. A fix call takes it from the system message of the writing call. The word step of «Конспект» adds it itself, and the writer does not get it twice. A Playbook edition saved before the protocol has no such file, and its instructions stand alone.

**The place stands in the text, with no new field.** A local word and the common word are two words. The translation or the caption names the place, such as «я стою (в Испании)». Trainer code compares translations without that label. So one word is never a wrong option for the other, and both words answer the shared translation.

**Two later checks use the same protocol.** Their instructions are written now, so the later tasks do not change the Playbook again.

- The norm check (`content/tutor/norm-check.md`) reads a new «Конспект» and its words before the Ученик sees them. It returns only the changed parts.
- The rule check (`content/tutor/rule-check.md`) runs on «Здесь ошибка». It reads one rule and the rules of the same lessons in the other place. It fixes all that say the same, and it tells the Ученик what was wrong or why the rule is right. So a fix can change «Конспект» with no redo of the lesson.

**The norm check is off at first.** `NORM_CHECK` is empty, or `tutor` or `lesson` picks the model. Code takes a changed part only when it adds no violation of the Code Checks. The length limit of a lesson does not count here: an added person or label must not be lost for it. A check that fails saves the lesson as written. `mise run eval:norm-price` reads the newest daily copy of production and prints the price that each model adds to a lesson. It also prints which models fix both examples of the request. The product owner then sets the cheapest of those in `prod.env`.

**Considered options:**

- A copy of the protocol in each instruction. Rejected: the copies would drift apart.
- A data field for the place of a word. Rejected: the translation and the caption already show it, and ready data would need a migration.
- The protocol of the current build for old editions. Rejected: a lesson keeps the edition it started with.

**Consequences:**

- Ready lessons are not redone.
- The Playbook edition changes, so a stored exercise is written again at its next use.
- Every call pays for the protocol, so its text is short. The Trainer holds the money of a call in advance, by the length of its prompt. A long protocol would take the money held for the last voice check.
- The money limit of a session does not change. A 60-minute session, which no longer starts, now pays to write tasks for 2 new rules, not 3, and no questions of «Ответьте собеседнику» after them.
