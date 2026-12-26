# A session takes each word once

A «Тренажёр» session asked the same few words again and again: it took first the words it had met, so a Learner with hundreds of words saw only a handful of them ([task](https://127.0.0.1:19173/tasks/926dda22-85a8-4c2a-82fb-90c3906753ba)). Now a session asks about 1.5 different words for each of its minutes and repeats a word only after a mistake.

**Words.** A task takes a word that the session has not used, in the order of the session: the last lesson, then due words, then new ones. One word in three is due or learned before (it has an answer of an earlier session), so such a word goes ahead when there are too few. The words of the last lesson come before this rule. «Найди пары» uses three words, and the session gives it when the tasks left, one word each, cannot reach the number of words, or all the words of «Словарь» when they are fewer. It takes no word at «пишет сам», and such words ahead of the others do not stop it: it starts with the first unused word that it can ask about. While the next word is of the last lesson, or is a due or learned one that one in three needs, only such a word starts it, else the next word comes alone. With no unused word left, the word used longest ago comes again. Words with a stored question wait for the turns of «Ответьте собеседнику».

**Rules.** While the session has words, one rule comes at most 2, 6 or 12 times in 10, 30 or 60 minutes, and no two tasks ask about the same sentence. A rule step with no such task gives a word. A session with no words repeats the rule tasks as before.

**Mistakes.** A word or a rule with one mistake comes once more at the end, in the order of the mistakes, or before the end when nothing else is left. After a second mistake it waits for another session: it comes again only when the session has nothing else to give.

The session keeps the used words and the used sentences in the stored task (`workout.task`), so the database does not change.

**Considered options:**

- To read the used words from the answers. Rejected: a replaced task has no answer, «Переведите вслух» saves no word, and the order of the words of «Найди пары» is lost.
- Less choice of exercises, so that each task is shorter. Rejected: it is out of the scope of the task.

**Consequences:**

- A word that comes once rises at most one level in a session. A new word reaches «пишет сам» after right answers in at least two sessions, on different days.
- With too few words, a word comes many times and can rise more than one level, because each task compares with the level it was given at.
- A Learner whose words are mostly at «пишет сам» can get fewer words than the number: «Найди пары» takes no such word.
