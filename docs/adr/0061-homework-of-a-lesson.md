# «Домашка»: one homework for each lesson

> Since [0066](0066-a-homework-keeps-what-the-check-changed.md) a check keeps what was wrong inside the homework, so «Nothing wrong is kept» no longer holds. The own text gets fixes with reasons in place of tips. Since [0075](0075-class-practice-follows-the-class-and-keeps-its-mistakes.md) a class lesson has one homework for the class, and the app keeps the mistakes of class learners. The rest of this record still holds.

The 60-minute session was one long run of short tasks. The Learner now gets a homework of about half an hour in its place: «Прочитать», «Заполнить» and «Написать» on one lesson ([task](https://127.0.0.1:19173/tasks/5cef1def-103a-4789-8de6-6a2585160914)). The start screen offers 10 minutes, 30 minutes and «Домашка». An open 60-minute session can be finished, and its result stays.

**Making.** The lesson model writes the three parts in one request, at the first opening. It gets the rules of the lesson, its words with translations and words of earlier lessons, and nothing about the Learner. Code checks the shape of each part, and the model fixes once the parts that fail. The homework is kept on one row (`homework`), and a later opening calls no model.

**Cost.** One try costs at most $0.06: each call gets no more answer tokens than the rest of that money pays for. The app pays for at most three tries. A try that the provider refused is not billed and does not count. A claim on the row keeps two requests from making the same homework, and a claim older than 3 minutes counts as a failed try.

**Checking.** All checks of one homework cost at most $0.02. The money of a call is taken from the row before the call, so two checks cannot share it. Code checks the choices and the gaps first; the Tutor gets the answers in own words, the gap answers that code refused and the own text. With no money left, code finishes the check: a gap answer that code refused is wrong, an open answer stays as written with «Можно так», and the own text stays as written with the reason.

**Accents.** A gap answer that differs from the right one in capitals and accent marks only is right. Spanish «ñ» and German «ä», «ö», «ü» are letters of their own, so the plain letter is not accepted. Serbian is compared in Cyrillic, where «č», «ć», «š», «ž» and «đ» are letters of their own.

**Nothing wrong is kept.** A check keeps the right forms and removes what the Learner wrote in that part. The screen gets no right answer before the check of its part.

**What comes back.** The word or the rule of a failed gap is marked as after a wrong answer of a session, once. A gap targets only words without the mark «Знаю».

**Languages.** «Домашка» is where the sessions are (`TRAINER_LANGUAGES`).

**Considered options:**

- To make the homework of each lesson ahead, when the lesson is read. Rejected: the app would pay for homework that most Learners never open.
- One request for each part. Rejected: the parts train the same words and rules, and three requests send the lesson three times.
- A list of the mistakes of the own text. Rejected: the app does not keep mistakes of the Learner.

**Consequences:**

- The first opening takes up to a few minutes, and the screen says what goes on.
- A homework that was made stays as it is: a lesson that is read again with «Сделать заново» keeps it. It goes away with its lesson.
