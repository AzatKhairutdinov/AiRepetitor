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

- **Speech:** the worker reads recordings with Whisper, or with offline TinyASR when the Team chooses it in the Team Console; install the TinyASR models once with `apps/worker/scripts/install-tinyasr-models.sh`.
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

## Продакшн

Production runs on the product owner's Mac. It serves the web app and the API together, with no Cloudflare account, no domain and no HTTPS. The reasons are in `docs/adr/0009-production-on-the-owners-mac.md`.

**Address:** `http://repetitor.local:8080` on the same Wi-Fi. `mise run prod:status` also prints the address by IP, for a device that cannot find the name.

### Commands

| Command                            | What it does                                                                                                                |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `mise run prod:install`            | Sets up folders, secrets, the worker and the services, then runs the first deploy. Safe to run again.                       |
| `mise run prod:deploy [commit]`    | Deploys the newest green commit of `main`. With a commit, deploys that one, even when its check is red or it failed before. |
| `mise run prod:status`             | Shows the services, the running version, health, the last deploy, the newest copy and the address.                          |
| `mise run prod:uninstall`          | Stops the services and removes their agents. Data, copies, logs and secrets stay.                                           |
| `mise run prod:team:grant <email>` | Gives the account with that email the Team role in production.                                                              |
| `mise run prod:restore [folder]`   | Without a folder, lists the daily copies. With one, puts that copy back after you type `yes`.                               |

The deploy agent looks at `main` every 5 minutes. It deploys a commit only when its `check` run on GitHub is green and the commit was not tried before. If the new release does not pass the health check, the old release comes back, and the failed commit is not tried again until you force it with `prod:deploy <commit>`. A rollback covers code only: the database migrations stay, and `prod:restore` repairs the data. A restore keeps the data it replaces in `state.before-restore-<time>`; remove that folder yourself. The daily job that removes originals (the cron in `apps/api/wrangler.toml`) stays off in production.

### Where things live

| What                       | Where                                                                                                                           |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Data (databases and files) | `~/Library/Application Support/AiRepetitor/state` (`v3/d1` and `v3/r2`)                                                         |
| Daily copies               | `~/Library/Application Support/AiRepetitor/backups`, one folder per day at 03:15, the 14 newest stay                            |
| Copies before a deploy     | `~/Library/Application Support/AiRepetitor/deploy-copies`                                                                       |
| Releases                   | `~/Library/Application Support/AiRepetitor/releases`; `current` is the running one, `previous` the one before                   |
| Logs                       | `~/Library/Logs/AiRepetitor`: `api.log`, `mdns.log`, `backup.log`, `deploy.log`, `worker.log`; one file per deploy in `deploy/` |
| Secrets                    | `~/.config/airepetitor`: `prod.vars` (the master file), `worker.env`; never in the repository                                   |

Do not delete `prod.vars`: its `BETTER_AUTH_SECRET` signs sessions and file links, and a new one logs everybody out. A deploy never changes it.

### What the Mac needs

- **Stay logged in after a reboot.** The services are LaunchAgents of your user, so they start when you log in, not when the Mac boots. With FileVault on, macOS cannot log in automatically; after a reboot, enter the password once. Until then production is down.
- **Stay awake.** A sleeping Mac answers nobody. On power, run `sudo pmset -c sleep 0` yourself; the scripts never call sudo.
- **Tools.** `mise`, `ffmpeg` and `ffprobe` must be installed before `prod:install` (`brew install ffmpeg`). `pandoc` is optional.
- **The same network.** The Learners' devices must be on the Mac's Wi-Fi. When the Mac's IP changes, the name service restarts the API by itself.
