# The words of «Словарь» go into 23 fixed Topics or into «Разобрать»

Before, the Tutor named the Topic of a new word freely. It often took the theme of the lesson, so one Dictionary got many Topics that were almost the same. Now there is one list of 23 Topics for every Profile and every language: 7 general ones and 16 of life (`apps/api/src/scopes/textbook/topics.ts`). The app makes no other Topic for a new word.

**Who chooses.** The Tutor, by the meaning of the word, in the same request that writes the Textbook edit. The rules are at the field `topic` in `content/tutor/textbook.md`. A word the Tutor is not sure of goes into «Разобрать», which is not one of the 23.

**Code keeps the list.** The schema of the answer allows the 23 names or none. Code reads the name again when the edit goes in: another name, or none, is «Разобрать». So this holds for every Edition of the Playbook and for an edit stored before the list.

**Storage.** `dictionary_topic.key` marks a Topic the app made; it is unique for a Profile and never changes. «Разобрать» is a row with the key `unsorted`. A row is made when a word needs it.

**A known word keeps its Topic.** Only a word in «Разобрать» can get a Topic from a later lesson.

**The Learner can move a word** to another of the 23 Topics (`moveDictionaryWord`). The move changes only the Topic of that word of that Learner. A later lesson keeps the choice by itself: it changes a Topic only of a word in «Разобрать», and a Learner cannot choose «Разобрать». A mark of the move is kept for a lesson made again ([0035](0035-the-words-of-a-lesson-follow-its-redo.md)). «Отменить» puts the word back into the stored Topic it was in, so a Topic left with no word stays stored.

**Older Topics have no key.** They keep their titles and words. «Словарь» shows them after the fixed Topics, and two stored Topics with one title as one. The move of the old word Topics of the Textbook (ADR 0023) makes such Topics too. The app sorts their words once.

**The sort of older Topics.** The Workflow `OneTimeJobs` runs `sortOldWords` after the move of ADR 0023, so no person starts it. A request to the app starts the Workflow while a word is in a Topic with no key.

- One Profile is one question to the Tutor (`content/tutor/dictionary-sort.md`), with each word, its article, translation and example. The instruction has the same Topic rules as `textbook.md`; a test compares them.
- The Tutor chooses a name of the list or none. None, and a name outside the list, is «Разобрать».
- The app accepts an answer only if it names each word once. Otherwise it writes nothing.
- One D1 batch moves the words of the Profile. It changes only the Topic of a word, and only of a word that is still in its old Topic.
- The emptied Topics stay stored. «Словарь» does not show an empty Topic.
- The sort costs at most $0.02 for a Learner, all Profiles and tries together. Before a call, the app adds the recorded cost to the highest price of the call. A call with no usage in the answer counts at that price.
- A failed Profile is tried again, at most three times after each start of the app.

**In «Тренажёр»** the name «Разобрать» says nothing about a word, so no hint gives it.

**Check.** `evals/dictionary-topics/` holds words of five languages with the accepted Topics. A person runs it with `mise run eval:dictionary-topics`, because it calls a paid model.

**Considered options:**

- To keep free names and show the Tutor the known ones. Rejected: the lists of two Learners, or of two languages, still differ.
- A second request that only chooses Topics. Rejected: every lesson would cost more and take longer.
- To keep the key of the Topic in `dictionary_word` with no rows in `dictionary_topic`. Rejected: the words of older Topics need their rows, so the screen would read two sources.

**Consequences:**

- A wrong choice stays until the Learner moves the word. No person checks the sorted words.
- A Profile with so many words that one question costs more than the limit keeps its old Topics. This starts at about a thousand words.
- The recorded cost goes away with a deleted Material, so the limit can then count too little.
- A change of the list is a change of code and of the instructions.
