# An explanation does not repeat the corrected word, and estar is checked for the taste of food

This adds to [0071](0071-a-fix-of-a-letter-is-explained.md). A check on production showed that an example after «Так же:» can repeat the word that the check had just corrected. It also missed «es» about the taste of the dinner of that evening. The task of this merge request, of 2026-12-29, asks to fix both.

**Other examples only.** The instruction asks for other words or phrases after «Так же:», and for no «Так же:» when there is none (`content/tutor/homework-check.md`). The model can still repeat the word, so code now takes it out of the model's explanation. An example goes when it is the right words of the place, the right words of the matched fix, or one word that the fix changed. A side of a pair «X → Y» counts in the same way. Capitals, punctuation, one leading article and a translation do not count; an accent mark does. With no example left, only that sentence goes. This holds for each learned language.

**Estar for the taste of food.** A new rule of the instruction, for Spanish only: the taste of food that somebody eats now or has just eaten takes estar. Code does not check it, because code cannot know what a letter is about.

**Considered options:**

- To trust the instruction alone. Rejected: the Learner should never see the corrected word there.
- To drop each example that holds a changed word. Rejected: it removes another phrase with the same rule, such as «una mesa» after the fix of «un».
- A second request to the model. Rejected: it costs more.

**Consequences:**

- The rule about the two sentences of an explanation is checked before the removal, so an explanation can end with one sentence.
- The change under `content/` makes a new Playbook edition, so sessions write their saved tasks again.
- Letters checked earlier stay as they are.
