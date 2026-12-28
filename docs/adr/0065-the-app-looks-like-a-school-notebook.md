# The app looks like a school notebook

The app had the look «Светлое стекло»: see-through panels, cards with shadows, drop lists under «Конспекты» and «Учебник», and «Содержание» beside a lesson. The product owner approved a mockup of an open school notebook ([task](https://127.0.0.1:19173/tasks/a8f21da4-6cce-4342-ba2a-8767a9db865c)). Every screen now takes that look.

**Paper on a cover.** A dark blue cover holds squared sheets with red margins. From a window width of 900 px two sheets lie open with a fold between them. A narrower window shows one sheet. A screen with no spread of its own stands on one sheet. Printed paper gets the text only.

**Plain colours.** Both themes take the notebook colours. There is no blur, no see-through panel and no shadow. The words of the studied language are blue. The marker and the main button are a yellow stroke. A button that holds a choice stays blue. The names `Glass`, `glassClass`, `bg-ivory` and `shadow-glass` stay and draw plain paper, so the screens that wait for their own task keep their code.

**The menu opens pages.** «Конспекты», «Учебник», «Словарь» and «Тренажёр» are tabs, and each opens its page at once. The lists under «Конспекты» and «Учебник» are gone. «Мой профиль» keeps the languages, «Мои данные», the Team links and «Выйти».

**A lesson on the notebook.** The heading «Урок N» opens the list of the lessons, the newest first. The number is the place of the lesson in upload order among all lessons of the language, so it goes down when an older lesson is deleted. A list of topics on top replaces «Содержание»: it names the topic on screen and scrolls to the chosen one. Rules stand on the left sheet and examples on the right one. A retelling stays one column.

**One drop list.** Lessons and topics open the same list, and so will word topics. It shows full names, a short hint and groups, has a search box above 12 rows, and closes on Esc or a click outside.

**What this replaces:**

- [ADR 0063](0063-a-topic-of-a-lesson-stands-in-two-columns.md): the width of the window now decides between one and two columns, because «Содержание» no longer takes a part of it. A table too wide for its sheet still takes the whole width. The words of a lesson take one column on each sheet instead of up to three.
- [ADR 0061](0061-homework-of-a-lesson.md): only how «Домашка» looks, when its screen moves to the notebook. What it checks and keeps does not change here.

**Considered options:**

- To copy the code of the mockup. Rejected: the app has its own parts and theme classes, and the mockup shows look and behaviour only.
- To store the number of a lesson. Rejected: the list of lessons already gives its place, and stored data does not change.
- To rename the glass parts now. Rejected: it would change screens that this look does not lay out yet.

**Consequences:**

- The dark paper is lighter than the old dark page, so some contrast ratios in the dark theme are lower than before. Every text still has at least 4.5, which `tokens.test.ts` checks.
- A device that asks for reduced motion gets no motion.
- «Учебник», «Словарь», «Тренажёр» and «Домашка» get their own notebook layouts in later tasks. They use these parts and change no colour.
