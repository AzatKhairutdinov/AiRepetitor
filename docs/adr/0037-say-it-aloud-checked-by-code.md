# Code checks what the Learner says in «Повторите вслух»

«Тренажёр» had no task with the voice of the Learner. Now it has «Повторите вслух»: the Learner says a phrase, reads what the app heard, then asks for the check.

**Turns.** In the word part, every third task is a talk task: «Ответьте собеседнику» and «Повторите вслух» in turns. The rule part and the closing repeat round have no «Повторите вслух».

**The phrase.** A lesson example of 8 words or fewer, else the word with its article. A word marked «Знаю» is not asked.

**Recognition.** Whisper large-v3-turbo on DeepInfra, with the key of the other models (`shared/models/speech.ts`). The API sends the sound to the model and keeps only the text. Nothing stores the sound or writes it to a log. The TinyASR setting stays for lesson recordings ([0010](0010-tinyasr-second-speech-provider.md)): that engine runs in the Rust worker, not in the API.

**The check.** Code only (`spoken.ts`), with no model call. It looks for the words of the phrase in the heard text, in their order. Extra words, capitals and punctuation do not count. Latin and Cyrillic are one script of Serbian. A number in digits equals the same number in words, from 0 to 9999: `numberWords.ts` writes out each way to say the digits and compares. The server checks the text it heard itself, not a text from the browser. There is no score of pronunciation.

**Practice only.** The answer is a `workout_answer` row with no word and no rule. It counts in the result of the session. It does not change the level of a word, and no word comes back because of it.

**Voice off.** `workout.voice_off` stays for the rest of the session. It is set by «Сейчас не могу говорить», by a device with no microphone, by a refused microphone, by a browser that cannot record, by a failed recognition and by a spent limit. A usual word task takes the place of the «Повторите вслух» task. «Ответьте собеседнику» goes on with typing.

**Cost.** Speech counts in the limit of $0.035 of a session ([0024](0024-rule-tasks-written-by-the-model.md)). Before a call the session reserves the price of 30 seconds, then keeps the price of the length that the service reports. The browser stops a recording at 30 seconds, and the API takes at most 1 MB. A file made by hand can be longer than 30 seconds in 1 MB. It can pass the limit by the price of that one call; the next call is refused.

**Considered options:**

- The speech recognition of the browser. Rejected: not all browsers have it, and it is another recognition service.
- A model that judges the answer. Rejected: a cost for each task, and the Learner already sees the heard text.
- To read number words into numbers. Rejected: a reader for six languages can make a number of words that do not say one.

**Consequences:**

- Voice needs the DeepInfra key. Without it the Learner gets the reason and the session goes on in text.
- Each call is a row of `workout_model_call` with its cost and its minutes, as the other model calls of a session are. The cost screen of the Team shows the calls of Materials only, so it does not show these rows.
- The recorder of the upload window is now in `apps/web/src/shared/voice/`, for both screens.
