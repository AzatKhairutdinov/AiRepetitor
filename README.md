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
  - `src/scopes/<scope>/` the logic, one folder for each scope of the system map; other code imports a scope only through its `index.ts`
  - `src/handlers/` thin hand-written handlers, flat because Orval writes the stubs there; each one calls a scope
  - `src/shared/` code that no scope owns; it imports nothing from a scope
- `apps/web/` React and Vite; the code check guards its style rules ([ADR 0010](docs/adr/0010-web-base-and-style-rules.md))
  - `src/scopes/<scope>/` the screens of one scope, its `routes.tsx` and its `index.ts`
  - `src/shared/` code that no scope owns; `src/components/`, `src/lib/` and `src/styles/` are common code too
  - `src/app/` the shell: providers, the layout and the sign-in gate; `src/main.tsx` builds the route table from the scopes
- `tools/workspace-plugin/` Nx generators (`endpoint`, `app-api`, `app-web`); `endpoint` takes the scope that owns the new logic
- `architecture/` the system map as LikeC4 code: products, scopes, clients, external modules and processes ([ADR 0008](docs/adr/0008-likec4-system-map.md)); the Team page «Карта системы» (`/team/map`) draws it in the web app
- `.dependency-cruiser.cjs` the layer rules of `apps/api/src` and `apps/web/src`: code sits in `scopes/<scope>` folders named after the scopes of the map, and the code check fails on a deep import, a cycle and the other broken layers ([ADR 0011](docs/adr/0011-scopes-and-layer-control.md)); `mise run architecture:graph` writes a report of the scopes

Work happens on branches and pull requests; see `.claude/rules/git-workflow.md`.

Work on AiRepetitor arrives as requests through the Polymath pipeline: the operator files a request with the `/new-request` command, and agents write the code and tests, review them and merge.

The pipeline's agents work in a dedicated workspace image, built from `.devcontainer/workspace.Dockerfile`, and run the full `mise run check` in it; `docs/adr/0007-workspace-image.md` explains why the image exists.

The full `mise run check` scans the git history for secrets (Betterleaks). Keep secrets only in `.dev.vars` or in Wrangler secrets, never in tracked files.

`mise run security` scans `pnpm-lock.yaml` for known vulnerabilities (OSV). CI runs this scan once a week and whenever the lockfile changes.

## Продакшн

Production runs on the product owner's Mac with Docker Compose. It serves the web app and the API together, with no Cloudflare account, no domain and no HTTPS. The reasons are in `docs/adr/0009-production-on-the-owners-mac.md`. The compose file is `deploy/compose.yaml`. It starts four services: the app (web and API), the worker, the updater (Watchtower) and the backup service.

**Address:** `http://repetitor.local:8080` on the same Wi-Fi. See "Адрес" below.

### First start

1. Install Docker Desktop and [mise](https://mise.jdx.dev). In Docker Desktop, turn on "Start Docker Desktop when you sign in to your computer".

2. Create the secrets file. The file stays outside the repository, and only you can read it:

   ```sh
   mkdir -p ~/.config/airepetitor
   cp deploy/prod.env.example ~/.config/airepetitor/prod.env
   chmod 600 ~/.config/airepetitor/prod.env
   ```

3. Fill in `~/.config/airepetitor/prod.env`. Make `BETTER_AUTH_SECRET` and `WORKER_TOKEN` with `openssl rand -hex 32`. Take `DEEPINFRA_API_KEY` from your DeepInfra account. Set `BETTER_AUTH_URL` and `BETTER_AUTH_TRUSTED_ORIGINS` as the section "Адрес" says.

4. Start production with `mise run prod:up`. Docker pulls the images, which takes a few minutes the first time.

5. Check it with `mise run prod:status`. When the app is "healthy", open the address and create the first account.

The images are `ghcr.io/azatkhairutdinov/airepetitor-app` and `ghcr.io/azatkhairutdinov/airepetitor-worker`. They are public, so no login is needed. The tags are `main` (the newest) and `sha-<commit>`. `.github/workflows/publish.yml` builds and pushes both after the `check` of a `main` commit is green.

### Commands

- `mise run prod:up` starts production, or applies a changed `prod.env` or compose file. It is safe to run again.
- `mise run prod:status` shows the services and the answer of the health check.
- `mise run prod:logs` shows the last 100 lines of every service and follows new lines.
- `docker compose -f deploy/compose.yaml logs -f app` follows the log of one service (`app`, `worker`, `watchtower` or `backup`).
- `docker compose -f deploy/compose.yaml down` stops production. The data stays in the volume.

### Automatic update

Every 5 minutes the updater looks for a new image of the app and of the worker. When it finds one, it pulls the image and restarts that service. It needs no token, no open port and no runner. The app applies the database migrations when it starts. A change reaches production up to 5 minutes after its image is published.

The cron that removes originals (in `apps/api/wrangler.toml`) stays off in production.

### Rollback

Pin the previous image. Find its tag `sha-<commit>` in the packages of the repository on GitHub, then run:

```sh
APP_TAG=sha-<commit> WORKER_TAG=sha-<commit> mise run prod:up
```

The updater follows only the tag a service runs, so a pinned image stays. To follow `main` again, run `mise run prod:up` without the variables.

A rollback covers code only. The database migrations stay, so a migration must work with the old code too. Nothing rolls back by itself: if a new image is unhealthy, `mise run prod:status` shows it, and you pin the previous tag. There is no database copy before an update. The daily copy is the only one.

### The Team role

To give an account the Team role, replace `name@example.com` with its email and run:

```sh
docker compose -f deploy/compose.yaml exec -w /app/apps/api app /app/node_modules/.bin/wrangler d1 execute DB --local --persist-to /data --config wrangler.prod.toml --command "UPDATE user SET role = 'team' WHERE email = 'name@example.com'"
```

### Restore of a copy

Every day at 03:15 the backup service writes `airepetitor-<time>.tar.gz` into `~/Backups/airepetitor` and keeps the 14 newest days. For the seconds of the copy it stops the app.

1. List the copies with `ls ~/Backups/airepetitor`.

2. Stop the app and the worker with `docker compose -f deploy/compose.yaml stop app worker`.

3. Put the copy back. Replace the name in `ARCHIVE`. The command first saves the data it replaces as `before-restore-<time>.tar.gz` in the same folder. Remove that file yourself when you no longer need it.

   ```sh
   docker run --rm -e ARCHIVE=airepetitor-<time>.tar.gz \
     -v airepetitor-data:/data -v ~/Backups/airepetitor:/archive \
     --entrypoint sh offen/docker-volume-backup:v2.43.0 -c '
       set -e
       tar -czf "/archive/before-restore-$(date +%Y-%m-%dT%H-%M-%S).tar.gz" -C /data .
       find /data -mindepth 1 -delete
       tar -xzf "/archive/$ARCHIVE" -C /data --strip-components=2
       chown -R 10001:10001 /data'
   ```

4. Start production with `mise run prod:up`, then check `mise run prod:status`.

The copy holds the databases and the uploaded files, not the state of running workflows.

### Where things live

- **Data (databases and files):** the Docker volume `airepetitor-data`, with `v3/d1` and `v3/r2` inside.
- **Daily copies:** `~/Backups/airepetitor`. To use another folder, set `BACKUP_DIR` when you run `mise run prod:up`.
- **Secrets:** `~/.config/airepetitor/prod.env`. Never put it in the repository.
- **Logs:** inside Docker. Read them with `mise run prod:logs`.

Do not delete `prod.env`: its `BETTER_AUTH_SECRET` signs sessions and file links, and a new one logs everybody out. Do not run `docker volume rm airepetitor-data`: it deletes the data.

### What the Mac needs

- **Docker Desktop must run.** It must start at login (step 1 of the first start). The services restart with it.
- **Stay logged in after a reboot.** Docker Desktop starts when you log in, not when the Mac boots. With FileVault on, macOS cannot log in automatically. After a reboot, enter the password once. Until then production is down.
- **Stay awake.** A sleeping Mac answers nobody. On power, run `sudo pmset -c sleep 0` yourself.
- **The same network.** The Learners' devices must be on the Mac's Wi-Fi.

## Переезд со старой установки

Do this once, if the Mac still runs the old installation (launchd services and the folder `~/Library/Application Support/AiRepetitor/state`). The move copies the data and leaves the old folder, so you can go back. Choose a time when nobody works in the app.

1. Prepare the secrets as in steps 2 and 3 of the first start. Copy `BETTER_AUTH_SECRET`, `WORKER_TOKEN` and `DEEPINFRA_API_KEY` from `~/.config/airepetitor/prod.vars` into `prod.env`. Use the same `BETTER_AUTH_SECRET`, or all sessions and file links stop working. Do not change `prod.vars`.

2. Stop the old services. A leftover old service would hold port 8080 or run a second worker.

   ```sh
   for label in io.airepetitor.prod.api io.airepetitor.prod.mdns io.airepetitor.prod.deploy io.airepetitor.prod.backup io.airepetitor.worker; do
     launchctl bootout "gui/$(id -u)/$label"
     rm -f "$HOME/Library/LaunchAgents/$label.plist"
   done
   ```

3. Make the volume and copy the data into it. The command also gives the files to the app user.

   ```sh
   docker volume create airepetitor-data
   docker run --rm \
     -v airepetitor-data:/data \
     -v "$HOME/Library/Application Support/AiRepetitor/state":/old:ro \
     --entrypoint sh offen/docker-volume-backup:v2.43.0 \
     -c 'cp -a /old/. /data/ && chown -R 10001:10001 /data'
   ```

4. Set the address as the section "Адрес" says, then run `mise run prod:up`.

5. Check: `mise run prod:status` shows a healthy app, and `curl http://localhost:8080/health` answers. Open `http://repetitor.local:8080` and sign in with an account you had before.

The old folders (`state`, `backups`, `releases` and the logs) stay on disk. Delete them yourself when production has run well for some weeks. The old daily copies are not in the new format. To use one, copy its `v3` folder into the volume the way step 3 does.

## Адрес

Learners keep opening `http://repetitor.local:8080`. The name now comes from the Mac's own computer name, and macOS announces it with Bonjour. No script of ours does it.

1. Set the name once with `sudo scutil --set LocalHostName repetitor`. Check it with `scutil --get LocalHostName`. If another device on the network already uses `repetitor`, macOS adds a number to the name. Then rename one of them.
2. In `~/.config/airepetitor/prod.env`, set `BETTER_AUTH_URL=http://repetitor.local:8080`.
3. Set `BETTER_AUTH_TRUSTED_ORIGINS` to start with `http://repetitor.local:8080`. If a device cannot find the name, add the Mac's network number after it, for example `http://repetitor.local:8080,http://192.168.1.20:8080`. Find the number with `ipconfig getifaddr en0`.
4. Run `mise run prod:up` to apply the change.

Nothing rebuilds the network number. When it changes, edit `BETTER_AUTH_TRUSTED_ORIGINS` and run `mise run prod:up` again. A fixed address for the Mac in your router avoids this. The address with the name keeps working in both cases.
