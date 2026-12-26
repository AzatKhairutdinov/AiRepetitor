# Code refuses a wrong formula, a false mistake pair and a heard-only example

> Since [0046](0046-the-app-keeps-no-mistakes.md) the model writes no pair of a wrong phrase and a right one. So the checks of pairs are gone, at the fix limit too. The matching of a wrong phrase stays only to clean saved lessons. The checks of formulas and of word examples still hold.

Lessons showed formulas whose result did not come from their parts, such as «yo + paso → paso». They showed «mistakes» that were no mistakes, such as «No me gustáis → No me gustáis». A word of «Словарь» had an example that speech recognition had broken: «Las baterías no eran votos, no funcionan.» Code now checks all three.

**Formulas.** `formula.ts` judges the look of a formula, not its grammar. At least one part is in the studied language. The result holds each such part, its form or a contraction («a + el» → «al»). A change of ending passes («-ar» → «-ado»). A formula with no result passes. An irregular form passes when the result has another word for each part that it does not show: «ir + форма „я“» → «voy». The word of an ending counts as such a word: «amar + -o» → «amo», «行く + ます» → «行きます». So some wrong formulas with a long result pass. Code takes every Cyrillic word for Russian. So it refuses a Serbian formula in Cyrillic.

**Pairs.** The two sides are the same when they differ only in spaces, stars or a final period. Capitals and accents count. The Digest also refuses a pair whose wrong side the lesson itself uses as correct. That means a written file, an example or a table holds it as a whole phrase. So «Hay muchos libros → Hay unos libros» passes unless one of them holds «Hay muchos libros». The text of an audio or video file does not count: it may be garbled. The Textbook gets only the formula check and the equal-sides check.

**A formula belongs to one block.** The later block is wrong.

**At the fix limit.** Code drops a false pair and the formula of the later block. A table keeps its view without its wrong formula. A formula view or a correction view that is still wrong becomes the simple table ([0032](0032-textbook-sheets-show-views.md)). The simple table takes no wrong formula and no equal pair.

**Word examples.** This replaces one rule of [0033](0033-a-word-step-takes-the-words-of-a-lesson.md). An example need not stand in the lesson any more: the Tutor may write a new short sentence. It must still hold the word or its form. Code removes an example that stands in a recording and in no written file, even when the Digest repeats it ([0029](0029-code-removes-a-wrong-field-of-a-new-word.md)). Code does not check that a new sentence makes sense. The Methodologist reads it.

**Considered options:**

- To check the grammar of a formula. Rejected: it needs rules of each language.
- To ask a model about each formula and pair. Rejected: the cost, and code finds the reported defects.
- To keep the rule that an example stands in the lesson. Rejected: a garbled recording passes it, and a good new sentence fails it.

**Consequences:**

- A correct formula of an unusual shape can fail. The Tutor then gets one more fix round, or the view becomes simpler.
- Stored lessons do not change. A change of an old Textbook sheet may leave out its wrong formula or pair.
