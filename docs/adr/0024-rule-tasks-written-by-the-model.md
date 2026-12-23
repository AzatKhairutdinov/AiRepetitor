# The model writes the rule tasks, and a session has a cost limit

«Потренировать правило» trains the rules of «Учебник». Its tasks are «Впиши форму», «Разложи по группам», «Найди ошибку» and «Измени предложение». Code cannot make these tasks from a rule, so the Tutor writes them.

**A doubtful task is not shown.** Code checks each written task first: one right answer in the right shape, no answer in the hint, plain Russian. Then the Methodologist reviews the rest. A task stays only if the review says that it is good. Code checks each answer of the Learner. A model reads an answer only as [ADR 0026](0026-model-judges-refused-written-answers.md) says.

**The app keeps good tasks.** `rule_task` stores a task with a hash of its rule and the edition of the instructions. A changed rule or changed instructions get new tasks. The next session uses the stored tasks. It pays for new tasks only when a rule has too few, or when all stored tasks are too few for its rule time.

**The Learner does not wait.** The web app asks for the preparation once, when the session starts, and does not wait for it. The request does the two model calls itself. Word tasks come first. While there is no rule task, word tasks fill the rule minutes.

**Cost limit.** AI work of one session costs at most $0.035, for each session length. Before a call, the app reserves the largest cost that the call can have, in one SQL statement on `workout_model_call`. So two requests cannot pass the limit together. After the answer, the app writes the real cost over the reserved one. A call without an answer keeps the reserved cost, because the provider can still count it.

**Considered options:**

- A Workflow or a flow machine for the preparation. Rejected: two calls do not need it, and the word tasks already hide the wait.
- To write the tasks when a lesson is processed. Rejected: it changes lesson processing, and it pays for rules that the Learner never trains.
- To check the limit after each call. Rejected: one long answer can then pass the limit.

**Consequences:**

- A call with little money left gets fewer answer tokens, and its answer can be cut. Then the session uses the tasks that it has.
- If the Learner leaves the app, the preparation can stop. The next session asks again.
- A wrong task can still pass both checks. No person reads the tasks.
