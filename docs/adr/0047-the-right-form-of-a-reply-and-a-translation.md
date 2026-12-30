# A right reply or translation with a slip is shown in its right form

> Since [0082](0082-class-practice-follows-the-class-and-keeps-its-mistakes.md) a wrong reply of a class learner is kept with its sample as a mistake. The rest of this record still holds.

«Ответьте собеседнику» and «Переведите вслух» judge the meaning only, so an answer with a slip is right. The Learner saw the sample or the lesson phrase and could not see the slip. Now the Learner sees their own sentence after «Чуть точнее», with the changed words marked, and one short Russian reason ([task](https://127.0.0.1:19173/tasks/4e6f9709-ff0c-4392-b68a-acc6aa40d7a1)).

**One request.** The judging call also returns `corrected` and `reason`. There is no new model call, table or column, and the session limit stays. A wrong or missing field never changes the judgement.

**Code checks the model** (`scopes/workouts/correction.ts`), because a model likes to rewrite a sentence:

- Capitals and punctuation are no slip. In a said answer the recognition wrote the accents, so accents on Latin letters are no slip there. Japanese marks and Serbian letters count.
- Words are compared one by one; Chinese and Japanese character by character. A word is kept when 1 letter changed in a word of 4 letters or fewer, or 2 in a longer one.
- The right form must keep two thirds of the Learner's words. It can add two words, or a third of the answer's words if that is more. Else the model wrote another sentence, and the screen shows the sample or the lesson phrase as «Можно и так».
- A reason is one line of at most 120 characters that passes the plain-Russian checks. Else there is no reason.

**Nothing is kept.** The right form is part of the verdict of the current task. The next task takes its place. This agrees with [0046](0046-the-app-keeps-no-mistakes.md): the app keeps no list of mistakes.

**Considered options:**

- A second request after a right judgement. Rejected: more money from the $0.035 of a session and a longer wait.
- To trust the marks of the model. Rejected: code cannot then tell a correction from a rewrite.

**Consequences:**

- A short answer with two changed words, such as «el casa» → «la casa», keeps too few words and gets no «Чуть точнее».
- A change of 1 or 2 letters that makes another word counts as a kept word. The instructions of the Tutor tell it to fix slips only.
- The instructions of both judgements are longer, so a judgement costs a little more.
