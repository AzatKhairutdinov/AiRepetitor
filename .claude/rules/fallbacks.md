# Fallbacks lead the Learner to a result

Every failure path (worker, API, flows, UI) ends in the best result still reachable, never in a dead end.

- **Keep the partial result.** One bad page, file or Topic does not throw away the rest; it is skipped with a marker and the Learner is told what was skipped.
- **Retry transient errors automatically** (network, 429, 5xx, a lost lease) with a bounded number of attempts.
- **Then hand the Learner one action**: a plain-Russian reason from the Learner's point of view («не удалось прочитать фото: текст не разобрать») plus the button that fixes it («Повторить», «Загрузить другой файл»). «Повторить» resumes from the failed step and reuses everything already done.
- **Say it in the Chat** when a fallback changes what the Learner gets.
- Every reason text lives in one place per component (`apps/api/src/processing/reasons.ts`, worker constants), so the wording stays consistent.
