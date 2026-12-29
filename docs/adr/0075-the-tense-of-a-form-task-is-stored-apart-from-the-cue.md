# The tense of a form task is stored apart from the cue

A cue of «Впиши форму» such as `hablar · nosotros` allows forms of more than one tense. A Learner could give a right form and be told that it is wrong. The task of this merge request asks the form task to name the needed tense or mood.

**Decision.** The Tutor writes the name in its own field, `tense`, empty when the cue needs none. Code joins it to the cue for the Learner and for the Methodologist: `hablar · nosotros · pretérito perfecto`. The stored `cue` does not hold the name. So the phrase check of [0072](0072-a-right-answer-has-more-than-one-wording.md) does not count it as a word of the cue, and drops a phrase that holds it. The Methodologist drops a task whose shown cue still allows another right form, or whose tense name is wrong.

**Considered options:**

- The Tutor writes the tense inside `cue`. Rejected: code cannot tell a tense name from other words of a cue, such as «la casa». The phrase check would take the name as a word that the answer may hold.
- Code takes the tense from the tense tables of «Учебник». Rejected: not every language or rule has such a table, so code would have to guess the tense.

**Consequences:**

- The changes under `content/` make a new Playbook edition. The app stops using the saved rule tasks, sentences and questions and writes new ones, with paid model calls.
