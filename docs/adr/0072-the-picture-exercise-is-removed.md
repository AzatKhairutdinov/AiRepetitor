# «Выберите картинку» is removed, and the app draws no pictures

The product owner removes «Выберите картинку», an exercise of «Тренажёр» (the task of this merge request). The pictures give the Learner nothing, because the app does not teach a word through a picture. The pictures are also extra trouble.

**What goes.** The exercise, the job that draws and checks the pictures, its instruction `tutor/pictures.md`, and the settings and prices of the drawing and the check. After a lesson the app makes no call for a picture, also not for an old word or a picture that still waits.

**What stays.** The tables `picture` and `picture_redraw`, the `word_task` rows of the kind `picture` and the picture files. No migration runs and nothing is deleted: the owner decides that separately. The names of the three model steps stay, so the cost report shows past picture costs as before. The worker keeps the price of `Qwen/Qwen3-VL-30B-A3B-Instruct`, which it also uses. The schemes of a rule ([0031](0031-a-rule-view-beside-the-rule-text.md)) are other drawings and stay.

**A session that is open at the release.** It can hold a stored picture task.

- With no answer, the next request gives another task. A hint or an answer for the old task gets "stale", so the app asks for the next one and counts no mistake.
- When the time is over, the Learner still gets a word task in its place. A repeat of a mistake stays owed and comes as a repeat.
- With an answer, the task keeps its saved verdict.

**What this replaces:** [ADR 0030](0030-pictures-of-meanings-drawn-ahead.md). It also ends the redraws of [ADR 0068](0068-the-old-pictures-are-drawn-again-once.md) and [ADR 0069](0069-the-drawing-text-sends-no-lone-word.md).

**Considered options:**

- To stop new drawings and keep the exercise with the stored pictures. Rejected: the pictures teach nothing.
- To delete the stored pictures and their data now. Rejected: it cannot be undone, and the owner decides it separately.
- To change the stored picture tasks with a migration. Rejected: the code of the session replaces them when they are asked for.

**Consequences:**

- A session has one exercise less. The other exercises fill its length.
- The stored pictures keep their place in storage.
- `dictionary_word.extra` ([0033](0033-a-word-step-takes-the-words-of-a-lesson.md)) is still written, and nothing reads it now.
