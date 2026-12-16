# Quality gates

- The one check command is `mise run check` (same set CI runs). Run it before pushing.
- `mise run check:container [ref]` runs the same check in the workspace image from `.devcontainer/devcontainer.json`, as CI and the pipeline agents do (ADR 0013).
- `mise run fix` applies autofixes.
- Never disable a lint rule, loosen a check, skip a hook or add a suppression without human approval. Exceptions must be narrow, justified, and carry a review date.
- Never turn a failing check into a warning to make it pass.
