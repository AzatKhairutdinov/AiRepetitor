---
name: new-endpoint
description: Add or change an API endpoint in this repo. Use when the user wants a new route, a changed request/response shape, or a new API model.
---

1. Pick the scope that owns the logic: a folder of `apps/api/src/scopes`, named after a scope of `architecture/products.c4`. The generator does not create a scope folder, and it fails when the folder or its `index.ts` is missing.
2. New operation: run `pnpm nx g @airepetitor/workspace-plugin:endpoint <opName> --route=/path --scope=<scope> [--method=get|post|put|delete]`. It appends the operation and a response model to `specs/main.tsp`, writes a stub function `apps/api/src/scopes/<scope>/<opName>.ts` and exports it from the scope's `index.ts`, regenerates the contract, and Orval creates the handler stub in `apps/api/src/handlers/<opName>.ts`.
3. Changed shape: edit `specs/main.tsp`, then run `mise run generate`. Never edit `libs/contract/**`.
4. Fill in the model in `specs/main.tsp` (replace the TODO) and regenerate. Write the logic in the stub function of the scope.
5. Write the handler body in `apps/api/src/handlers/<opName>.ts` (hand-written, never overwritten). Keep it thin: read the session, validate, call the scope function through `../scopes/<scope>/index.ts`, map the result to a response. Do not import a file of a scope other than its `index.ts`.
6. Add a Vitest test next to the scope function, and one for the handler if it has its own branches.
7. Run `mise run check` and fix everything it reports. Ask a human before disabling a rule.
