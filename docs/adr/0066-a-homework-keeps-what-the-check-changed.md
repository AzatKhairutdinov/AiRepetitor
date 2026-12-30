# A homework keeps what the check changed

> Since [0071](0071-a-fix-of-a-letter-is-explained.md) a fix of the letter has a fuller explanation in place of one short line, and a repeated mistake is one line. Since [0082](0082-class-practice-follows-the-class-and-keeps-its-mistakes.md) the app keeps a list of the mistakes of class learners, and their wrong answers leave the homework after 60 days or at removal. The rest of this record still holds.

The check showed the right answer, but not why it changed the answer of the Learner. «Домашка» now takes the notebook look of [0065](0065-the-app-looks-like-a-school-notebook.md) and explains each fix ([task](https://127.0.0.1:19173/tasks/3741efbf-9685-4807-860c-ac86a5949002); the decisions of its request are of 2026-12-28).

**Inside the homework.** The row of a homework keeps two things more. A gap that is not right keeps what the Learner wrote; an empty gap keeps nothing. Each changed place of the own text keeps its old words, its right form and a reason. Both go away with their lesson. The app still keeps no list of mistakes, and «Тренажёр» reads nothing new. This narrows [0046](0046-the-app-keeps-no-mistakes.md) and [0061](0061-homework-of-a-lesson.md) for the homework only.

**Letter and fix list.** In place of 2 or 3 general tips, the Tutor writes the right text and a list of fixes: the old words, the new words and why. Code finds the changed places by comparing the two texts, numbers them, and gives each place the reason of the fix that quotes it. So no change is lost when the list is wrong or short. A reason that is not one short line of plain Russian is left out. A word that was added or removed takes the word beside it. A changed capital letter or punctuation mark is a changed place too. Changed places that one fix covers are one place, so a moved word has one number. It stays one request, and the checks of one homework still cost at most $0.02.

**Nothing to fix.** The screen says «Все правила на месте.». A text that the app could not mark says why in its place: it is in another language, far too long, or no money is left.

**Older homework.** A letter that was checked before keeps its red places and its tips. A gap that was checked before shows no old answer. New contract fields are optional, so stored rows do not change.

**Considered options:**

- To ask the model for the places of the fixes. Rejected: a model counts places badly, and a change that it forgets would stay unmarked.
- A second request for the reasons. Rejected: it costs more and can disagree with the right text.
- A table of mistakes. Rejected: the app does not keep a list of mistakes.
