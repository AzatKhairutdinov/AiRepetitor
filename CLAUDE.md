## How work arrives

Work arrives as a task of the delivery pipeline. A task carries its decisions; make engineering choices yourself and record them in the code, `GLOSSARY.md` or a new ADR in `docs/adr/`. See `.claude/rules/git-workflow.md`.

## Quality gates and generated code

- Agents run the quick check `mise run check:affected [base]` before they finish (ADR 0016). CI and the merge run the full `mise run check`. `mise run check:links-external` tests links to outside sites and is manual. Fix with `mise run fix`. `mise run check:container` runs the full check in the workspace image, as CI does (ADR 0013). Regenerate contract code with `mise run generate`.
- `libs/contract/**` is generated from `specs/*.tsp`; never hand-edit. See `.claude/rules/`.
- When a check fails, fix the code. Ask a human before disabling a lint rule or loosening a check.
- Scaffold with Nx generators: `pnpm nx g @airepetitor/workspace-plugin:<endpoint|app-api|app-web>`. The `endpoint` generator needs `--scope=<scope>`, an existing scope folder of `apps/api/src/scopes`.
- API handlers in `apps/api/src/handlers/` are hand-written; routes, validators and the client are generated.
- Web screens: build them from the parts in `apps/web/src/components/CATALOG.md`, by the rules in `.claude/rules/web.md`.

## System map

- The system map is LikeC4 code in `architecture/`; `pnpm run architecture:validate` checks it. See `docs/adr/0008-likec4-system-map.md`.

## Layers

- New logic goes in a scope folder: `apps/api/src/scopes/<scope>` for the API and `apps/web/src/scopes/<scope>` for web screens. The folder name is a scope id of `architecture/products.c4`. Code that no scope owns goes in `shared/`; the web shell goes in `apps/web/src/app/`.
- Other code imports a scope only through its `index.ts`. Export from `index.ts` only what callers use.
- Keep API handlers thin: read the session, validate, call one function of a scope through its `index.ts`, map the result to a response. The logic lives in the scope.
- Put a new web screen in a web scope folder, with its routes in the scope's `routes.tsx`, exported from `index.ts` and added to the route table in `apps/web/src/main.tsx`. Do not put a screen in `shared/` or `app/`.
- Code sits in scope folders named after the scopes of the system map. The code check (`depcruise`) fails on a deep import into a scope, on common code that uses a scope, on web code that uses the API and on a cycle. `mise run architecture:graph` writes a report of the scopes. See `docs/adr/0011-scopes-and-layer-control.md`.

## Git workflow

Commit on the task's branch; the pipeline pushes, opens the pull request, runs CI and merges. Never push to `main`. See `.claude/rules/git-workflow.md`.

## Delivery pipeline

- The pipeline's workspace and agent hub settings are files in `pipeline/`; how to apply them and what a new install needs is in `.claude/rules/delivery-pipeline.md`.

## Environments and production

- Production runs on the owner's Mac; a merge into `main` reaches it through published images and Watchtower. Read `.claude/rules/production.md` before anything that touches production, and `.claude/rules/environments.md` for which command touches which environment.

## Security

- `mise run check` scans git history for secrets (Betterleaks). Keep secrets in `.dev.vars` or Wrangler secrets, never in tracked files.
- `mise run security` scans `pnpm-lock.yaml` for known vulnerabilities (OSV). It runs weekly and on lockfile changes in CI.
- Fix a vulnerable dependency by upgrading it or with a pnpm `overrides` entry. Ask a human before ignoring an advisory.
- Code is licensed PolyForm Noncommercial 1.0.0; see `LICENSE`.
