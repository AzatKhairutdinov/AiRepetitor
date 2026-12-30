# A class notebook is a profile

The Tutor's cabinet needs classes, and lessons that reach each learner of a class. The request of the cabinet decided on 2026-12-29: "A profile of the class — `profile` gets `classroomId`, and processing runs on it unchanged."

**Notebooks.** A row of `profile` with `classroomId` is a class notebook. The Tutor has one for the class, and each learner has one. A row without it is an own notebook. Partial unique indexes keep:

- one writable own notebook for each person and language,
- one notebook for each person and class.

`GET /profiles` lists the own notebooks in `items` and the class notebooks of a learner in `classes`. Code that asks for the own languages of a person reads `items` only.

**The end of a membership.** `releaseClassProfile` clears `classroomId` on the same row, so the notebook keeps all its content. Beside a writable own notebook of the same language, the row is `readOnly` and keeps the class name in `formerClass`. The row has `removalMessageDue` until the person reads the removal message, and the API gives this mark with the notebook: «Скачать всё» in the message takes the marked notebooks.

**The account.** The list of profiles also gives the Tutor state (`tutor_access`, by e-mail), the login, the e-mail and whether the removal message is still due. A login account has an internal address, and the API does not give it.

**One interface first.** The operations and fields of the cabinet are all in `specs/main.tsp`. An operation with no behaviour yet refuses with 403.

**Considered options:**

- A separate table for class notebooks. Rejected: processing, «Учебник», «Словарь» and the workouts all belong to a profile, and each would need a second path.
- A foreign key on `originId`, the source of a copied row. Rejected: a copy stays when its source is deleted.

**Consequences:**

- Each place that creates an own notebook must not name `(user_id, language)` as a conflict target: the index is partial.
- `readOnly` and `classroomId` are data. Each operation that changes a notebook must refuse them itself.
- The migration only adds tables and columns, so an earlier image still reads the database. An earlier image cannot create an own notebook: it names the old conflict target.
