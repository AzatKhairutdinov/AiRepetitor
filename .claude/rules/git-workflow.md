# Git and pull request workflow

- A task runs on its own branch. Commit there; the delivery pipeline pushes the branch, opens the pull request, runs CI and merges.
- Never push, never open or merge a pull request yourself, never force-push, never commit to `main`.
- One concern per task. Keep the change small enough to review in one sitting.
- Before finishing, run the quick check `mise run check:affected` and fix what it reports. CI and the merge run the full `mise run check`.
- Commit subjects follow Conventional Commits: `<type>: <what>`, with types `feat`, `fix`, `chore`, `docs`, `refactor`, `test`, `ci`.
- Tests for new or changed behaviour go in the same task as the change.
- Leave major dependency bumps for a human to merge.
