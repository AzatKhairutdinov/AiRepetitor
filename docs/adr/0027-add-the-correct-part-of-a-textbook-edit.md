# A change of «Учебник» can now go in partly

Before, the app applied a change of «Учебник» in full or not at all. One wrong word example could keep a whole lesson out of «Учебник» and «Словарь». Now, if a remark or a Code Check violation stays after all fixes, the app removes only the smallest wrong part. The rest goes in.

**Which version.** The app trims the reviewed version with the lowest score. On a tie, it takes the later one. An accepted version still goes in as it is.

**Code removes, no model.** A remark names its place with a quote. A violation names its part. `trim.ts` removes that part and runs the Code Checks again until nothing is wrong. Nothing reviews the result again.

**What goes.**

- A wrong word example, article or preposition: only that field. The word goes in.
- A wrong line of a rule or a table: only that line. The rule goes in, also with no example.
- A wrong word, translation or title: the whole word or rule.
- A change of an old rule never loses an old line. The app skips that part of the change.

**A remark with no place.** The quote of a repeated-rule remark may name no line. Then the app skips all rule changes and adds the words. For a remark of another kind with no place, nothing goes in.

**What the Learner reads.** «Чат» names each word and rule that was skipped whole: «Не добавил из урока: …». It says nothing about a removed example, article or line. With nothing left, «Учебник» stays as it was.

**Considered options:**

- To ask the Tutor to remove the wrong parts. Rejected: it costs one more call, and the answer needs a new review.
- To remove the whole rule or word that a remark touches. Rejected: the lesson loses correct parts.

**Consequences:**

- A trimmed change can keep a fault that no remark and no check named.
- A quote that stands in two places removes both.
- An attempt that started before the release ends as before. «Повторить» and the automatic retry use the new rules.
