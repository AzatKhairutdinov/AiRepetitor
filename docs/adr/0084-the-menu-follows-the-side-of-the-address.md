# The menu follows the side of the address, and the name opens one window

A Tutor can also learn a language, so one account has two sides: the cabinet and the notebooks.

**Side.** An address under `/tutor` is the cabinet; `/profiles` and `/languages` are the learner side. «Мои данные» and the Team pages belong to neither: the menu keeps the side that the device showed last. No setting of the account holds the side.

**Window.** The letter and the name at the top right replace «Мой профиль» of [ADR 0065](0065-the-app-looks-like-a-school-notebook.md). The window has the languages and the classes on the learner side only.

**Correction.** The page of a class lesson is «Конспект» with a change handler (`DigestView`, `onEdit`). The changes stay in the page until «Сохранить», which sends the whole lesson. «Отменить правки» drops them.
