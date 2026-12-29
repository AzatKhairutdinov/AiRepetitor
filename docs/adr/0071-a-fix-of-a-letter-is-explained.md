# A fix of a letter is explained, and a mistake is listed once

The list «Что исправлено» often did not explain the mistake. The product owner said: «Если бы я не знала, что это за ошибки, я бы ничего не поняла» (the task of this merge request; the decisions of its request were accepted on 2026-12-29). This replaces, for the letter, the rule of [0066](0066-a-homework-keeps-what-the-check-changed.md) that a reason is one short line.

**What the model writes.** For each fix the Tutor writes 2 to 4 short sentences for a Learner who does not know the rule, and the meaning of the right word (`content/tutor/homework-check.md`). It is the same request and the same model. The check always asks for 6000 tokens and waits up to 60 seconds. The money limit of a homework does not change.

**What code shows.** An explanation is shown when it has two or more sentences in Russian, each of at most 20 words, at most 400 characters in all and no stop word. Forbidden words of the glossary do not count: «урок» does not make a true explanation wrong. Else the meaning of the right word is shown in «», when it is Russian and at most 100 characters. Else the fix has no line of why. «Тренажёр» keeps its one short line.

**A repeated mistake.** Two places are one mistake when their words, before and after, are the same and the matched fix quotes the same words. Letter case does not count, except where it is all that changed. The later place names the first one in `sameAs` and has no explanation. The screen writes one line with all the numbers. The letter keeps each number.

**Words in the list.** The list shows changed words without the sentence marks at their ends (`now` of a place, and `was`). When only the marks changed, the list keeps them.

**Stored letters.** The new fields `now` and `sameAs` are optional, so a letter that was checked earlier looks as before.

**Considered options:**

- To trust the instruction and show every reason. Rejected: the model can still write one bare sentence, which explains nothing.
- To show no line when an explanation is not usable. Rejected: the meaning of the word still helps the Learner.
- A second request for the explanations. Rejected: it costs more and can disagree with the right text.
- To join the places of one mistake in the web app by their words. Rejected: the web app does not know which fix explains a place.

**Consequences:**

- A check of a letter can take longer and cost more than before, inside the same limit.
- Code checks the form of an explanation, not its truth.
