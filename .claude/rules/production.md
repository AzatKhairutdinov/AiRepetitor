# Production: how a change reaches it, and how to keep it safe

Production runs on the product owner's Mac with Docker Compose (`deploy/compose.yaml`, ADR 0009) at `https://repetitor.local` (Caddy with its local authority, ADR 0012). The commands and the restore steps are in `README.md`, section «Продакшн».

## How a change reaches production

1. A task merges into its request branch; the request merges into `main` after the full `mise run check` passes in CI.
2. After a green check on `main`, `.github/workflows/publish.yml` publishes `ghcr.io/azatkhairutdinov/airepetitor-app` and `-worker` with the tags `main` and `sha-<commit>`.
3. Watchtower on the Mac polls the `main` tag every 5 minutes and restarts the app and the worker with the new image. The app applies the D1 migrations when it starts.
4. Rollback: `APP_TAG=sha-<commit> WORKER_TAG=sha-<commit> mise run prod:up`. It does not undo migrations; only a restore from a copy does.

Watchtower swaps images only. After a change of `deploy/Caddyfile` run `docker compose -f deploy/compose.yaml restart caddy`: git replaces the file, so the bind mount keeps the old one and `caddy reload` fails. A change of `deploy/compose.yaml` (a new service, port or volume) or a new variable in `prod.env` is an operator step after the merge: make a copy, edit `prod.env`, run `mise run prod:up` from a fresh `main`, check `mise run prod:status`. Name this step in the pull request that needs it.

`mise run prod:up` does not pull images. After a merge that changes the images, run `docker compose -f deploy/compose.yaml pull app worker` first, or wait until `docker logs airepetitor-watchtower-1` shows the update session completed. A `prod:up` while Watchtower swaps the same containers fails: it leaves a stale `<id>_airepetitor-app-1` container in state Created that blocks every later start. Remove only that container (`docker rm`, never the volume), then run `prod:up` again. Check the running revision with `docker inspect airepetitor-app-1 --format '{{index .Config.Labels "org.opencontainers.image.revision"}}'`.

## Where things live

- Data: Docker volume `airepetitor-data` (`v3/d1`, `v3/r2`). HTTPS authority: volume `airepetitor-caddy-data`.
- Secrets: `~/.config/airepetitor/prod.env`, mode 600, never in the repository. `BETTER_AUTH_SECRET` signs sessions and file links; a new one logs everybody out.
- Daily copies: `~/Backups/airepetitor`, 03:15, 5 days (owner, 2026-12-25: more lessons, less space), on the same Mac. No copy leaves the Mac for now (owner's decision).
- `BETTER_AUTH_TRUSTED_ORIGINS` lists both `https://repetitor.local` and `http://repetitor.local`: behind Caddy, `wrangler dev` reports the `http` origin.

## Rules

- Only merged `main` reaches production. Never build or run a production image from a working copy.
- Never use production data to test or debug; use the dev or the test environment (`.claude/rules/environments.md`). Read production data only from a copy (`docker cp` into a scratch folder).
- Write to production data (a database edit, a restore, a deletion) only when the owner asks for it. Make a copy right before (`docker compose -f deploy/compose.yaml exec -T backup backup`) and stop the app and the worker during the write.
- Never remove or prune Docker volumes, run `docker compose down -v`, or delete the copies or `prod.env` unless the owner asks for it.
- Never print a secret. Read `prod.env` only by variable name or by hash.
- The daily job that deletes originals stays off in production (`apps/api/wrangler.prod.toml` has no `[triggers]`) until the owner switches it on. Build no retention or purge work before there are real users.
