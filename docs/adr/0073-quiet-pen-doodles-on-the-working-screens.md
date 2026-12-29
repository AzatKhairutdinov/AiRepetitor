# Quiet pen doodles on the working screens

The working screens get small pen drawings that change each day. «Учебник» and «Словарь» were screens with no drawings; they now have drawings in the margin. The task of this merge request asks for this.

**Where.** Left of the red line: «Конспекты», an open or waiting lesson, «Учебник» and «Словарь» have one or two doodles, or three hatched squares in a window narrower than 900 px. At the bottom right: the break and the result of «Тренажёр», «Домашка сделана», «Загрузите первый материал», the empty «Словарь» and an empty «Тренажёр». An empty «Учебник» has the margin only. A task, another window, a loading screen and an error have none. The pictures of the rules in «Учебник» stay hidden.

**Free place.** The part `Doodles` measures the sheet in the browser. It draws a doodle only when the box of the doodle is whole on the sheet and meets no text, control, table, picture or filled panel. It looks again when the size or the content of the sheet changes.

**The day.** Code makes each drawing from a seed: the day of the device and a number of the screen. So a screen keeps one drawing all day, and two screens differ. There is no image file, request or model call.

**One appearance.** A screen shows its doodles with a slow fade the first time in a visit, and at once after that. With reduced motion they show at once.

**Colour.** The primary colour of the theme: the pen blue, light in the dark theme. Paper gets no doodle, and a screen reader does not see one.

**Considered options:**

- A set of image files. Rejected: the set ends, and each file needs two colours and a place on the squares.
- A free place fixed for each screen in the layout. Rejected: the same place is empty on one lesson or window and full on another.

**Consequences:**

- Screen tests set one date, so their pictures do not change with the day.
- A new working screen places `Doodles` and gets a number in it.
