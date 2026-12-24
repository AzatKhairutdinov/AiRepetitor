# The app draws the picture of each meaning of a word ahead

«Выберите картинку», an exercise of «Тренажёр», shows four pictures for one word. To draw them during a session is too slow and has no price limit. So a job draws them ahead, after a Material is processed, and for the words that are already in «Словарь».

**Who does what.** The Tutor names the meanings of a word that can be drawn (`content/tutor/pictures.md`), each with one English sentence and the things that look like it. A picture service draws the sentence in one fixed style: `PrunaAI/p-image-2` on DeepInfra. A second model, `Qwen/Qwen3-VL-30B-A3B-Instruct`, sees the picture and four meanings. The picture passes when the model picks the right one and sees no letters. A failed one is drawn again at most two more times.

**The picture service is called in DeepInfra's own API**, because only it takes the size and the mode of a picture. The service gets the sentence and the style text, and nothing else.

**One meaning, one picture.** The table `picture` is keyed by the meaning in English, for example `bank (building for money)`. So two Learners and two languages share it. A `word_task` of the kind `picture` links a word to its pictures. An empty list means that the word cannot be drawn. A picture stays when its words are deleted.

**Money.** A word costs at most $0.005, all its meanings together. Before each drawing and check, one statement adds its highest price to the money spent on the picture. It makes no call that takes a word over its limit. A call that the service refused gives the money back. A call with no answer keeps it. A shared picture counts against every word that has it. Each meaning is drawn once before any is drawn again.

**When.** The job of one-time jobs (ADR 0028) starts when a word has no answer about its pictures, or a picture waits. It takes a word or a picture at most three times after each start of the app. A passed or refused picture is final, also after a change of the instructions.

**In a session.** A session reads only the pictures that passed. It calls no model and never waits for a picture. The four pictures come from four words of the Learner: no two words share a meaning or a translation. No two pictures look alike: they have the same English word, or the Tutor named one as a thing that looks like the other. A wrong picture looks like no meaning of the asked word. With fewer than four such words the session gives another exercise. The server signs a link to each picture when it gives the task, and keeps which one is right. When a picture does not load, the browser asks for another task with `skipPictures`, for the rest of the session. The server keeps nothing about it.

**Considered options:**

- To draw when a session needs a picture. Rejected: the Learner waits, and a failure leaves a task with no picture.
- One picture for each word of each Profile. Rejected: the same cat would be paid for many times.
- To keep the pictures of a word as ids in a column of `dictionary_word`. Rejected: `word_task` already holds what is made from a word, and it goes with the word.

**Consequences:**

- A wrong or odd picture can pass. No person looks at it.
- A meaning can stay with no picture for good.
- Two names of one meaning, such as `sofa (seat)` and `couch (seat)`, give two pictures. The Tutor sees the known meanings of close translations to prevent this.
- A look-alike that the Tutor did not name can stand beside the right picture.
