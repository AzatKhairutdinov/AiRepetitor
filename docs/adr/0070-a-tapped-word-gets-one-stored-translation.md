# A tapped word gets one short call of the Tutor, and the answer is stored

A Learner taps a word of the studied language in «Конспект» or «Учебник» and sees its translation in a window by the word. The task of this merge request asks for the meaning in that line, also for a word that works with its neighbour, such as «dejar de». The meanings that «Словарь» already has cannot give that.

**The call.** The Tutor model reads the topic title, the whole line, its Russian and the tapped word (`content/tutor/word-translate.md`). It is the cheap model of the Tutor, with a limit of 1000 tokens, 10 seconds and one retry after a refusal. Its cost is recorded on the lesson as the step `translateWord`. For a rule of «Учебник» it is the first uploaded lesson of the rule.

**The stored answer.** The table `word_translation` keeps one answer for each Profile, line and place of the word. The line is the key, not the lesson or the rule: the same line in «Конспект» and in «Учебник» is paid for once. A row goes with the lesson that paid for it. So a deleted lesson takes its answers with it, and their calls no longer count for the day.

**No call.** A word that stands alone on its line, with at most its article, has no context. Its translation comes from «Слова» of the lesson, else from «Словарь».

**The daily limit.** A Profile makes at most 200 calls for new words in a UTC day. A call that failed counts too. One SQL statement counts the calls and takes a place, so calls that run at the same time cannot pass the limit. With no answer the window shows the meaning of «Словарь» as «Обычное значение». For a changed form of a verb it reads the ready tables of verbs.

**The words of a page.** A word is a run of Latin letters in the stored text (`libs/formats/src/tappedWords.ts`). The web app and the API count the words with the same code, so a request names a word by its line and its number. A Serbian page in Cyrillic sends the Latin text.

**«В словарь».** The request names the word as the translation request did. The API takes the word and the translation from the stored answer, never from the request. A pair such as «dejar de» is a line of its own. The column `dictionary_word.added_by_learner` marks the word, so a lesson that is made again does not drop it. A later lesson that brings the same pair adds no second line.

**What this replaces.** The hints with a dotted line under some words of «Конспект» and «Учебник» are gone.

**Considered options:**

- To translate all words of a lesson when the lesson is written. Rejected: most words are never tapped.
- To answer from «Словарь» first. Rejected: its meaning may not be the meaning of the line, and it does not know a pair.
- To keep the answers in the browser. Rejected: after a reload, or on the phone, the same word would cost again.
- To take any new model or dictionary service. Rejected: the Tutor model is cheap and already in use.

**Consequences:**

- The first tap on a word waits for the model. The window shows «Перевожу…».
- A wrong answer of the model stays for that line and word: nothing asks for it again.
- A word of a heading of a topic is asked about with the first rule under it.
