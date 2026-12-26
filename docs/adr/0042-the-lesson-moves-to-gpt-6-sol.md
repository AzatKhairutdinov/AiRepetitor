# The lesson moves to GPT-6.2 Sol, and the check of the files goes first

On 2026-12-25 the owner decided to "move lessons to GPT-6.2 Sol (OpenAI)" ([request](https://127.0.0.1:19173/tasks/160ead84-98d6-425e-82a9-07ff8cd00b6d)). The steps of the lesson move one by one. The check of the files is the first. «Конспект» and «Учебник» keep their models until their own steps move.

**The lesson model.** A role of its own (`lessonModel`), with the key `OPENAI_API_KEY` and the settings `LESSON_BASE_URL` and `LESSON_MODEL`. OpenAI's API takes `max_completion_tokens` and no `temperature`. Other models get the same requests as before. Without the key the app sends nothing to OpenAI.

**One request for the files.** All files with no mark go in one request, and the answer has one verdict for each file by its number. A long file still goes in three parts. The long files that the parts reject are read whole, in one more request. The check asks for low reasoning effort. It writes no prompt cache: the texts of one lesson are not sent again, and a written token costs more than an input token.

**No answer stops the lesson.** The lesson shows «Репетитор сейчас недоступен» and «Повторить», no file gets a mark, and the files are not read again. An answer that cannot be read keeps the files, as before. A temporary error is tried again 3 times. An empty balance or a spending limit is not tried again.

**Considered options:**

- One request for each file, as before. Rejected: more requests, and each one repeats the instruction.
- Analyse all files when the model gives no answer, as before. Rejected: foreign files would get into the lesson. The later steps move to the same model, so they could not go on.

**Consequences:**

- OpenAI reads the texts of the Sources of each lesson.
- Production needs `OPENAI_API_KEY` in `prod.env`. Without it each new lesson stops at the check of the files.
- A request that OpenAI refuses for good, such as one too long for the model, stops the lesson too. «Повторить» sends the same request.
- The cost screen of the Team counts input, cached, written and output tokens, each at its OpenAI price.
