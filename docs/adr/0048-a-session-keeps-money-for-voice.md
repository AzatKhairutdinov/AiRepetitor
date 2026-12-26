# A session keeps money for voice and keeps the recording

Voice ended in the middle of a session: preparation and the written answers spent the limit, and then a recording was refused. One failed recognition also threw away the recording and turned voice off ([task](https://127.0.0.1:19173/tasks/9c8c9810-1faf-48f2-bd21-1062a4afc080)). Now the session keeps money for voice apart, and the Learner keeps the recording.

This replaces the «Voice off» parts of [0037](0037-say-it-aloud-checked-by-code.md) and [0038](0038-a-reply-can-be-said.md), and the money check before a recognition of 0037. The limit stays $0.035.

**Voice tasks.** A voice task is a task that offers a recording: «Переведите вслух» or «Ответьте собеседнику». A session of 10, 30 or 60 minutes gives at most 5, 15 or 30 of them. Then come word tasks, and a reply is for typing only.

**Money for voice.** While the Profile has a word to say, the session holds N × 600 + 1,200 millionths of a dollar, where N is the number of voice tasks. 600 is 30 seconds of recognition (100) and one check (500). Only the calls of voice can take this money: `recognizeSpeech`, `judgeReply` and `judgeTranslation`. The other calls keep clear of the part that voice has not spent yet. The judgement of a written answer takes up to the limit less that part, and the rest of the work 3,000 less.

**A recording is offered only when it can be paid.** «Говорить» shows only when the limit pays for one recognition and its check. A recording made with it is not refused for money. «Сказать ещё раз» shows only when the limit pays for one more.

**Preparation writes what it can pay.** A writing is sized before its call: rules, questions or the sentences of a word, so that the review keeps its money. With less money, a session writes for fewer of them, the first ones.

**One failure keeps the recording.** After a failed recognition, the screen offers «Попробовать ещё раз» with the same recording and a text field. The typed text is checked as a heard one. A success starts the count again. The second failure in a row turns voice off for the rest of the session. The failure count is in the stored task, so there is no new column.

**The reason comes with the next task.** The next task says that the recognition failed twice. When the session gives no more voice, the first task that would have had voice says so, once.

**Sound.** The browser keeps the recording in memory only, to send it again. The server still stores no sound and logs none.

**Considered options:**

- A higher limit. Rejected: it is not part of the task.
- To hold the whole voice money until the end. Rejected: money that voice spent would be held twice.
- To check the money again before a recognition. Rejected: the app would take a recording that it offered and then refuse it.
- A column for the failure count. Rejected: the count lives no longer than the tasks, and the stored task holds it.

**Consequences:**

- A long session writes much fewer new exercises. A session of 60 minutes has about $0.013 for preparation, so it writes tasks for about 3 rules at first.
- The price of a check, 500, is an assumption. The spare 1,200 covers a check that is reserved before it is made. Instructions about 1,000 characters longer use it up; the tests of the three lengths then fail.
- A retry and a new recording cost money. They can leave fewer voice tasks than N.
- A recognition is recorded without a money check, so it can pass the limit by its price. After two paid failures on the last voice task, the limit may not pay for the check of the typed text.
- The money held for voice is not released when voice goes off.
