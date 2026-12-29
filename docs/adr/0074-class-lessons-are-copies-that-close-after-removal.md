# Class lessons are copies that close after removal

A given lesson reaches each learner of a class, a later correction must reach it too, and a removed learner must lose the paid help but no lesson. This builds on ADR 0073: a class notebook is a profile.

**Copies.** The textbook of a class is merged one time, in the class notebook of the Tutor. A learner gets copies of the rows: Topics, Entries, Dictionary Topics and words, each with `originId`, the row it came from. The source marks and Angles of a copy name the copied lesson. `copyLessonContent` (`scopes/textbook/lessonCopy.ts`) makes the copy and takes each later correction into it, in place. So the id of a copy stays, and with it the progress. A notebook that left its class takes no correction. No model is called.

**Closed lessons.** A lesson is closed when it is a copy and its notebook has no class. `classLessonsClosed` (`scopes/textbook/closedLessons.ts`) is the one place of this rule. A rule or a word is closed only when each lesson that gives it is closed. A later subscription can open the lessons there.

On a closed lesson, the app calls no model:

- A tapped word gets the stored translation, else the one of «Слова» or «Словарь», else «Обычное значение». Else the server answers «Новые переводы в уроках класса закрыты.»
- «Здесь ошибка» is refused.
- «Тренажёр» and «Домашка» are refused ([0075](0075-class-practice-follows-the-class-and-keeps-its-mistakes.md)).
- The one-time jobs over all notebooks (`orchestration/workflow.ts`) ask only about what an open lesson gives (`openLessonIds`).

**Read-only notebooks.** Each operation that changes a notebook refuses a read-only one itself.

**Considered options:**

- One set of rows that the whole class reads. Rejected: each learner has own progress, known words and moved words, and keeps the lessons after removal.
- A «closed» mark on each row at removal. Rejected: an own lesson added later opens a rule again, and a mark would then be stale.

**Consequences:**

- A copy of a word matches a stored word of the notebook by spelling first, then by `originId`, since a notebook holds a word one time.
- A correction overwrites the fields of a copy. It keeps «Знаю» and a move to another Topic.
- The check of «Написать» names the rule of a mistake in its instructions. It gets the rules of the lesson for a class learner only, to keep the mistake ([0075](0075-class-practice-follows-the-class-and-keeps-its-mistakes.md)).
