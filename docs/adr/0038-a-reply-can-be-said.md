# The Learner can say the reply in «Ответьте собеседнику»

The reply of «Ответьте собеседнику» was written only. Now the Learner can also say it. The task uses the recording of «Повторите вслух» ([0037](0037-say-it-aloud-checked-by-code.md)): the same operation, the same limits, the same rules for the sound.

**Say, read, check.** The API keeps the heard text with the task and the app shows it. «Проверить» sends no text: the API judges the text that it kept, so it judges the text that the app showed. A new recording replaces that text and counts no mistake.

**One judge.** A said reply goes to the same judgement as a written one ([0026](0026-model-judges-refused-written-answers.md)). It changes the level of the word in the same way. The reply does not have to use the word.

**One text on the screen.** «Проверить» checks what the Learner sees last. Typed text hides the heard one. A new recording empties the field.

**Voice off.** A «Повторите вслух» task needs voice, so a word task takes its place. A reply does not need it: the same question stays and the Learner writes. «Сейчас не могу говорить» on a reply sends no request. The request for the next task tells the API.

**Cost.** Each recording is one paid call of the speech model, inside the limit of the session. The judgement costs as much as for a written reply.

**Considered options:**

- The heard text goes into the field, and the Learner corrects it. Rejected: the check is then of a written text, and the Learner did not say it.
- The browser sends the heard text back as the answer. Rejected: the API would judge a text of the browser, not the text it heard.
- A second recording operation for replies. Rejected: the same limits and reasons twice.

**Consequences:**

- A recognition error can make a good reply wrong. The Learner reads the text first and can say it again or write.
- A session can spend its limit on recordings. Then the Learner gets the reason and writes.
- There is no score of pronunciation, and no recording is stored.
