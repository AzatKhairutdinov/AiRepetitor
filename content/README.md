# Методичка

Методичка — файлы, по которым работают Репетитор и Методист (ADR 0005). Меняются через pull request.

- `templates/digest.md` — Шаблон Конспекта «Карта материала»; схема JSON — модель `Digest` в `specs/main.tsp`.
- `plain-russian.md` — правила Простого русского.
- `tutor/topics.md` — инструкция Репетитора «деление на Темы».
- `tutor/digest.md` — инструкция Репетитора «Конспект материала».
- `tutor/revise.md` — инструкция Репетитора «правка Конспекта».
- `tutor/digest-update.md` — инструкция Репетитора «новая версия Конспекта».
- `tutor/chat.md` — инструкция Репетитора «Реплика в Чате».
- `templates/chat.md` — заготовки Реплик Чата на случай, когда модель недоступна; раздел — событие Обработки.
- `methodologist/digest.md`, `methodologist/digest-update.md`, `methodologist/topics.md` — инструкции Методиста.
- `worker/vision.md` — инструкция vision-модели: переписать текст с фото или страницы скана. Worker получает её в задании.
- `checks.yaml` — Проверки кодом; схема — модель `CodeChecks` в `specs/main.tsp`.
- `tutor/topics.md`, `tutor/digest-update.md`, `methodologist/topics.md`, `methodologist/digest-update.md` — инструкции старой модели «Тема с Конспектом»; Обработка их больше не вызывает, их убирает тикет #58.
- Глоссарий — `GLOSSARY.md` в корне репозитория, входит в Методичку как есть.

Редакция методички — sha256 от отсортированных путей и содержимого всех этих файлов. `mise run generate` встраивает Методичку и Редакцию в API (`apps/api/src/playbook.generated.ts`), `mise run check` проверяет, что встроенная копия свежая.
