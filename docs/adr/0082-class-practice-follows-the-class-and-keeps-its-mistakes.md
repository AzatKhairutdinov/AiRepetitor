# Class practice follows the rules of the class, and class mistakes are kept

The Tutor reads in «Журнал» who did the homework, who practised and which mistakes the class makes. So the learners of a class need the same homework, the practice on class lessons must close after removal, and the app must keep their mistakes. This replaces [0046](0046-the-app-keeps-no-mistakes.md) for class learners and builds on [0081](0081-class-lessons-are-copies-that-close-after-removal.md).

**One homework for the class.** The first opening of the «Домашка» of a class lesson makes it on the row of the class lesson, whoever opens it. Each copy of the lesson takes that content, and its gaps name the words and rules of its own notebook (by `originId`). Answers, checks and the money of the checks belong to each copy. The homework of a class asks all words of the lesson, also those that one learner knows. `remakeClassHomework` makes it again after a correction of the lesson, one time for the class; a homework that a learner has started stays.

**Closed lessons.** Each operation of «Тренажёр» and «Домашка», and the pick of the next task, asks the closed-lesson rule of `scopes/textbook`. A word or a rule stays in use when an own lesson also gives it. A session on closed lessons ends at its next step. «Тренажёр» is off in a read-only notebook when the own notebook of that language has a lesson with words, rules or a homework.

**Mistakes.** The app keeps them only for a current member in the class notebook (table `mistake`), so a person without a Tutor has none, as before. A mistake is the wrong form, the right form, and the rule or the word. Three places write them:

- a wrong answer in «Тренажёр»; «Показать ответ» is no answer;
- a wrong gap of «Заполнить»;
- the check of «Написать»: the short phrase of each fix (at most 80 characters, and shorter than the letter), its correction and its rule. Never the letter. A new check of a changed text does not keep a fix again.

**Deleting.** `deleteOldMistakes` deletes the mistakes that are older than 60 days, and the wrong forms of that age in the homework of class learners. `forgetMemberMistakes` does the same for one removed member, at any age. A wrong form in a homework is what a gap got (`wrong`) and the old words of a changed place (`was`). The reason of a fix stays, and it can quote the old words. Lessons, words, rules, homework and progress stay.

**Reading.** `classPractice` gives for each member the homework ticks and the number of days of the last 7 (in UTC) with an answer in «Тренажёр» or a check of «Домашка». `classMistakes` gives the mistakes of the last 60 days. The cabinet of the Tutor calls these four functions of `scopes/workouts`.

**Considered options:**

- A homework for each learner. Rejected: «Журнал» compares the learners on the same tasks, and each homework costs a model call.
- Keep the mistakes of all Learners. Rejected: only «Журнал» reads them.

**Consequences:**

- The three paid tries to make a class homework are one count for the class.
- The check of «Написать» of a class learner sends the titles of the rules of the lesson, so the model can name the rule.
- A new homework of the class replaces the answers on the row of the class lesson itself.
