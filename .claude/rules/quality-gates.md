# Quality gates

- `mise run check` is the full check: the same set CI runs, and the gate before the merge.
- Agents run the quick check `mise run check:affected [base]` before they finish. It runs the cheap linters, then the heavy checks of the touched projects only; unchanged results come from the Nx cache (ADR 0014).
- `mise run check:links-external` tests links to outside sites. It needs the network, runs by hand and is not part of `check`.
- `mise run check:container [ref]` runs the same full check in the workspace image from `.devcontainer/devcontainer.json`, as CI and the pipeline agents do (ADR 0013).
- `mise run fix` applies autofixes.
- Never disable a lint rule, loosen a check, skip a hook or add a suppression without human approval. Exceptions must be narrow, justified, and carry a review date.
- Never turn a failing check into a warning to make it pass.
