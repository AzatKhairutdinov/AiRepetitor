# AiRepetitor

A TypeSpec-first TypeScript web app. See `docs/adr/` for the decisions behind the stack.

Licensed under PolyForm Noncommercial 1.0.0 (see `LICENSE`).

## Quickstart

Prerequisite: [mise](https://mise.jdx.dev). Everything else is pinned in `mise.toml`.

```sh
mise install        # pinned tools
mise run setup      # dependencies
mise run dev        # API on :8787, web on :5173 (creates .dev.vars and local D1 first)
mise run worker     # extraction worker; recordings need ffmpeg in PATH
```

- **No ffmpeg on this machine** (Homebrew fails on Intel Macs): `mise run worker:docker` runs the same worker in Docker with ffmpeg and pandoc from Debian.
- **Open it to the local Wi-Fi:** `mise run dev:lan` in place of `mise run dev` serves `http://repetitor.local:5173` to phones and laptops on the same network (macOS Bonjour; the name is announced while it runs).

## Everyday commands

| Command                | What it does                                              |
| ---------------------- | --------------------------------------------------------- |
| `mise run check`       | Every gate CI runs (lint, types, tests, builds, security) |
| `mise run fix`         | Apply autofixes                                           |
| `mise run generate`    | Regenerate `libs/contract` from `specs/*.tsp`             |
| `mise run db:generate` | New SQL migration from `apps/api/src/db/schema.ts`        |
| `mise run db:reset`    | Wipe and re-create the local database                     |
| `mise run security`    | Scan the lockfile for known vulnerabilities               |

## Layout

- `specs/` TypeSpec, the source of every API type
- `libs/contract/` generated routes, validators and client (never hand-edit)
- `apps/api/` Hono on Cloudflare Workers, Better Auth, Drizzle on D1
- `apps/web/` React and Vite
- `tools/workspace-plugin/` Nx generators (`endpoint`, `app-api`, `app-web`)
- `architecture/` the system map as LikeC4 code: products, scopes, clients, external modules and processes ([ADR 0008](docs/adr/0008-likec4-system-map.md))

Work happens on branches and pull requests; see `.claude/rules/git-workflow.md`.

Work on AiRepetitor arrives as requests through the Polymath pipeline: the operator files a request with the `/new-request` command, and agents write the code and tests, review them and merge.

The pipeline's agents work in a dedicated workspace image, built from `.devcontainer/workspace.Dockerfile`, and run the full `mise run check` in it; `docs/adr/0007-workspace-image.md` explains why the image exists.

The full `mise run check` scans the git history for secrets (Betterleaks). Keep secrets only in `.dev.vars` or in Wrangler secrets, never in tracked files.

`mise run security` scans `pnpm-lock.yaml` for known vulnerabilities (OSV). CI runs this scan once a week and whenever the lockfile changes.
