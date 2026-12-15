## How work arrives

Work arrives as a task of the delivery pipeline. A task carries its decisions; make engineering choices yourself and record them in the code, `GLOSSARY.md` or a new ADR in `docs/adr/`. See `.claude/rules/git-workflow.md`.

## Quality gates and generated code

- One check command: `mise run check`. Fix with `mise run fix`. Regenerate contract code with `mise run generate`.
- `libs/contract/**` is generated from `specs/*.tsp`; never hand-edit. See `.claude/rules/`.
- When a check fails, fix the code. Ask a human before disabling a lint rule or loosening a check.
- Scaffold with Nx generators: `pnpm nx g @airepetitor/workspace-plugin:<endpoint|app-api|app-web>`.
- API handlers in `apps/api/src/handlers/` are hand-written; routes, validators and the client are generated.
- Web screens: build them from the parts in `apps/web/src/components/CATALOG.md`, by the rules in `.claude/rules/web.md`.

## System map

- The system map is LikeC4 code in `architecture/`; `pnpm run architecture:validate` checks it. See `docs/adr/0008-likec4-system-map.md`.

## Layers

- Code sits in scope folders named after the scopes of the system map. The code check (`depcruise`) fails on a deep import into a scope, on common code that uses a scope, on web code that uses the API and on a cycle. `mise run architecture:graph` writes a report of the scopes. See `docs/adr/0011-scopes-and-layer-control.md`.

## Git workflow

Commit on the task's branch; the pipeline pushes, opens the pull request, runs CI and merges. Never push to `main`. See `.claude/rules/git-workflow.md`.

## Security

- `mise run check` scans git history for secrets (Betterleaks). Keep secrets in `.dev.vars` or Wrangler secrets, never in tracked files.
- `mise run security` scans `pnpm-lock.yaml` for known vulnerabilities (OSV). It runs weekly and on lockfile changes in CI.
- Fix a vulnerable dependency by upgrading it or with a pnpm `overrides` entry. Ask a human before ignoring an advisory.
- Code is licensed PolyForm Noncommercial 1.0.0; see `LICENSE`.
