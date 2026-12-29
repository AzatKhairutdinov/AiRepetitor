# A form task stores its right phrases, and a reply is accepted in doubt

The app told a Learner that a right answer was wrong in two places. In «Ответьте собеседнику» the judge refused a reply when it was in doubt. In «Впиши форму» only the form itself was right: «pocas tapas» for `poco · tapas` was a mistake. The task of this merge request asks to accept both.

**Replies.** An understandable answer to the question in the learned language fits, also far from the sample. In doubt it fits. An answer to another question, another language, a text with no sense and words that only repeat the question do not fit. Only the instruction changes (`content/tutor/reply.md`).

**Forms.** The Tutor writes with each form task its `phrases`: the answer with the other words of the cue, in each right order. Code keeps a phrase only when it holds a right answer as whole words and each other word is a word of the cue, used no more often than there. The Methodologist checks the word order. An answer is right when it is one of the answers or of the phrases, so the check calls no model. After a wrong answer with more words than the form, the app shows the first phrase.

**Considered options:**

- Code builds the orders of the cue words. Rejected: it would accept «tapas pocas», or need rules of word order for each language.
- The model judges a refused form. Rejected: each check would wait and cost money.
- Code looks for the form inside the answer. Rejected: it would accept a mistake in the other words.

**Consequences:**

- The two changes under `content/` make a new Playbook edition. The app stops using the saved rule tasks and writes new ones. Answers already given are not judged again.
- A task whose words can stand together and that has no phrase fails the review.
- `mise run eval:reply` sends replies in three languages to the Tutor, and a person runs it: it is paid.
