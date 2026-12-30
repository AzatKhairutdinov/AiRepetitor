# Giving a class lesson runs its Processing again, and then copies it

«Учебник» of a class holds only given and corrected text, and each learner gets copies of the rows ([0081](0081-class-lessons-are-copies-that-close-after-removal.md)). So a lesson must go into the class notebook of the Tutor before it goes to the learners, and this work must not be lost on a restart.

**Waiting.** A class lesson is a Material in the class notebook of the Tutor ([0080](0080-a-class-notebook-is-a-profile.md)), so it is processed one time for the class. Its Processing ends with the Digest: no words, no «Правка Учебника».

**Giving.** «Выдать классу» saves `givenAt`, the ticks and the new state of the Processing in one write (`startClassMerge`), and starts a resumed run. The run takes the words, makes «Правка Учебника» in the class notebook of the Tutor, and copies the lesson (`deliverLesson`). The lesson shows «Выдан» at once, and the learners see it when the run reaches the copies. The server makes no copy in the request.

**Correction.** «Сохранить» changes the lesson and the Digest of each copy in the class. For a given lesson the same run follows: it corrects «Учебник» of the class as «Сделать заново» does, then takes the change into the copies, and makes the homework of the class again ([0082](0082-class-practice-follows-the-class-and-keeps-its-mistakes.md)). Progress and answers stay.

**Failure.** The copies are a step of the Processing. It tries again by itself one time. Then the Tutor gets «Повторить», and a repeat of the copies changes nothing that is already right.

**Later learners.** `giveEarlierLessons` gives a member the lessons given to the whole class and those ticked for them. The entry by a link calls it. A lesson whose «Правка Учебника» is on its way comes with its run.

**Removal.** The membership gets `removedAt`, and the class notebook follows the rules of profiles: it keeps all. The next correction goes only to current members. A person who is added again is a new member with a new class notebook.

**Considered options:**

- A second machine for giving. Rejected: the Processing has the words, «Правка Учебника», its queue and its retries already.
- «Правка Учебника» before «Выдать классу». Rejected: the class would read text that the Tutor did not check.

**Consequences:**

- A correction reaches the Digest of a learner at once, and their rules and words when the run ends.
- A failed «Правка Учебника» holds back the lesson. «Повторить» of the Tutor goes on from there.
