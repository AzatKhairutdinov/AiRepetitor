# The words of «Словарь» go into 23 fixed Topics or into «Разобрать»

Before, the Tutor named the Topic of a new word freely. It often took the theme of the lesson, so one Dictionary got many Topics that were almost the same. Now there is one list of 23 Topics for every Profile and every language: 7 general ones and 16 of life (`apps/api/src/scopes/textbook/topics.ts`). The app makes no other Topic for a new word.

**Who chooses.** The Tutor, by the meaning of the word, in the same request that writes the Textbook edit. The rules are at the field `topic` in `content/tutor/textbook.md`. A word the Tutor is not sure of goes into «Разобрать», which is not one of the 23.

**Code keeps the list.** The schema of the answer allows the 23 names or none. Code reads the name again when the edit goes in: another name, or none, is «Разобрать». So this holds for every Edition of the Playbook and for an edit stored before the list.

**Storage.** `dictionary_topic.key` marks a Topic the app made; it is unique for a Profile and never changes. «Разобрать» is a row with the key `unsorted`. A row is made when a word needs it.

**A known word keeps its Topic.** Only a word in «Разобрать» can get a Topic from a later lesson.

**Older Topics have no key.** They keep their titles and words. «Словарь» shows them after the fixed Topics, and two stored Topics with one title as one. The move of the old word Topics of the Textbook (ADR 0023) makes such Topics too. A later change sorts them.

**In «Тренажёр»** the name «Разобрать» says nothing about a word, so no hint gives it.

**Check.** `evals/dictionary-topics/` holds words of five languages with the accepted Topics. A person runs it with `mise run eval:dictionary-topics`, because it calls a paid model.

**Considered options:**

- To keep free names and show the Tutor the known ones. Rejected: the lists of two Learners, or of two languages, still differ.
- A second request that only chooses Topics. Rejected: every lesson would cost more and take longer.
- To keep the key of the Topic in `dictionary_word` with no rows in `dictionary_topic`. Rejected: the words of older Topics need their rows, so the screen would read two sources.

**Consequences:**

- A wrong choice stays: nobody can move a word by hand yet.
- A change of the list is a change of code and of the instructions.
