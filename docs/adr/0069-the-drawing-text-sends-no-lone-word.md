# The drawing text sends no lone word, and 14 old pictures are drawn once more

14 pictures kept their thin look after the redraw of [ADR 0068](0068-the-old-pictures-are-drawn-again-once.md): the drawing service wrote the word into each new drawing, and the check refused it. The text held a line with the word alone («Draw this the largest and clearest: son.»), and the service took it for a title. The request asks to stop this for the 14 and for new meanings, and to keep the pictures blue ([task](https://127.0.0.1:19173/tasks/236ebc11-c8c9-4f5f-acd2-733d8f825288)). The drawing service, its price and the check stay.

**The mark of a meaning.** With each new meaning the Tutor says its `subject`: `thing`, `action`, `colour` or `other`. It is kept in `picture.subject`. A missing or unknown mark is dropped, and the meaning is kept and drawn. The migration marks the 14. Other stored pictures have no mark.

**The drawing text.** The sentence of the meaning comes first. Then:

- For a `thing`, one full sentence says that the thing is the largest and clearest. Other meanings, and a meaning with no mark, get no such line.
- Every request says that every object in the picture is blank. It names no bottles or signs, because the service may draw what the text names.
- A colour line asks for dark blue and pale blue only, also for a thing named in another colour. For a `colour` it lets only the named colour differ.
- The style text is last. It holds no colour sentence now, and its look does not change.

**A refusal for letters is kept.** When the check sees letters, `picture.refused_for_letters` is set. Each later drawing of the picture bans all writing and has no sentence about the largest thing. It is kept in the database, so a restart does not lose it.

**One more redraw of the 14.** A migration finds them by meaning, where the picture is `passed`, and opens their rows of `picture_redraw` again. Each row gets `drawings = 1`, so two new drawings are left, and `spent_micro_usd = 0`, so this try has its own $0.005. The old spend moves to the new column `earlier_micro_usd`, so the limit of $1.20 for all redraws still counts it. The old picture stays until a new one passes. If both tries fail, it stays for good.

**What this replaces:** [ADR 0068](0068-the-old-pictures-are-drawn-again-once.md) says that the redraw does not repeat. It repeats once, for these 14 only. The 207 redrawn pictures are not drawn again.

**Considered options:**

- To read the mark from the part of speech of the word. Rejected: it belongs to a word, not to a meaning, and a word can get it after the drawing.
- To ask the Tutor for a new sentence after a refusal for letters. Rejected: it adds a paid call within the limit of the word.
- To raise the limits of a redraw in the code. Rejected: finished rows stay closed, and the new try would not have its own limit.

**Consequences:**

- A meaning with no mark never gets the line about the largest thing.
- A drawing can still have letters or another colour: the text only asks.
