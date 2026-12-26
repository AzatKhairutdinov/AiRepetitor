# «Найди ошибку» takes sure mistakes only

«Найди ошибку» gave sentences that were right when read alone: a word was replaced with its opposite, or with another place or «how often» word of the rule ([task](https://127.0.0.1:19173/tasks/8ba4280e-3527-4873-952b-0a04956fb01c)). Now the Tutor and the Methodologist first read the wrong sentence alone, and the code refuses the cases that it can tell. A missing preposition is now a mistake too.

**Words the code refuses.** A task with one changed word is not stored in these cases:

- The two words are opposites of a short list per language, `apps/api/src/shared/opposites.ts`: words of place, time and frequency, and common adjectives.
- The two words stand in two different marks of the picture of the rule, or in two different steps of its scale. The rule shows them side by side as equal choices.

The code does not read forks and tables. They hold choices of grammar, such as «hay» and «está» or the forms of a verb, and these make real mistakes.

**A missing word.** The wrong sentence can lack one word of the right one. The code accepts it only when:

- the word is a preposition of the learned language, by the lists of «Учебник» (`textbook/wordFields.ts`);
- the sentence keeps at least three words;
- the hint does not name the word.

A tap on the word before or after the gap is right. After the answer, the app shows the right sentence with the added word marked.

**Saved tasks.** The change of the instructions makes a new edition of the Playbook, so sessions give no rule task saved before it. There is no job over saved rows.

**Considered options:**

- A second, blind review call. Rejected: it takes money of the session, and the review can ask the question first in the same call.
- A missing word of any kind. Rejected: a sentence without an adjective or an article is often still right.
- To drop pairs of forks and tables too. Rejected: it would drop real mistakes.

**Consequences:**

- The lists are not complete. Other pairs that both fit depend on the two models.
- The spell check reads some real words as typos, so the lists do not hold them: the German preposition under «on» and «above», the short form of the German «open», and the Serbian «expensive» of the masculine. An exception in `_typos.toml` needs the approval of a person.
- A language with no list of prepositions gives no task with a missing word.
- Japanese and Chinese have no list of opposites: their sentences have no spaces, so they give no «Найди ошибку».
- Rule tasks are written again, at the cost of the sessions that need them.
