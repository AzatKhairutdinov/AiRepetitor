# The app records the tenses of each rule

The window «Спряжение» has a switch: «Пройденные» or «Все времена» ([task](https://127.0.0.1:19173/tasks/460ae4e3-5a63-4f8d-8081-6e46d56cf364)). A tense is passed when a rule of «Учебник» teaches it. This record says how the app knows that. The request decided the meaning of «passed»: a tense that only appears in an example does not count.

**Saved with the rule.** `textbook_entry.tenses` holds the tenses that the rule teaches. No value means that the app has not recorded them yet.

**A job records them.** One background job asks the Tutor about each rule with no value. It takes the rules saved before this record and the new ones. It writes no text of «Учебник».

**No examples.** The Tutor reads the title, the explanation, the table or scheme and the exceptions. It does not read the examples, so a tense in an example cannot count. It does not read the Angles, which explain the same rule in another way.

**A changed rule.** A lesson that changes the explanation of a rule removes its value, and the job asks again. New examples or a new Angle keep the value.

**Spanish only.** Only Spanish verbs have the window and a tense list in the code. The app does not ask about the rules of another language. Their value stays empty until their window comes.

**Considered options:**

- The lesson model names the tenses in the «Учебник» edit. Rejected: the request keeps the way «Учебник» is written.
- Code looks for tense names in the text of a rule. Rejected: a rule can name a tense in Russian or name none.

**Consequences:**

- The tenses of a new or changed rule reach the window some minutes after the lesson.
- A wrong answer of the Tutor stays until a lesson changes the rule.
- A rule of a lesson with no answer stays with no value. The job asks again a few times after each start of the app.
