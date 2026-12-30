# Bluepen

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

- **Speech:** the worker reads recordings with Whisper, or with offline TinyASR when the Team chooses it in the Team Console; install the TinyASR models once with `apps/worker/scripts/install-tinyasr-models.sh` (in production the `tinyasr-init` service does it).
- **No ffmpeg on this machine** (Homebrew fails on Intel Macs): `mise run worker:docker` runs the same worker in Docker with ffmpeg and pandoc from Debian.
- **Open it to the local Wi-Fi:** `mise run dev:lan` in place of `mise run dev` serves `http://repetitor.local:5173` to phones and laptops on the same network (macOS Bonjour; the name is announced while it runs). While it runs, it sets `BETTER_AUTH_URL` to that name, so upload links work from a phone, and puts `http://localhost:5173` back when it stops.

## Everyday commands

| Command                         | What it does                                                          |
| ------------------------------- | --------------------------------------------------------------------- |
| `mise run check`                | Every gate CI runs (lint, types, tests, builds, security)             |
| `mise run check:affected`       | Quick check for agents: cheap linters, heavy checks of touched parts  |
| `mise run check:links-external` | Test links to outside sites (needs the network; manual, not in check) |
| `mise run fix`                  | Apply autofixes                                                       |
| `mise run generate`             | Regenerate `libs/contract` from `specs/*.tsp`                         |
| `mise run db:generate`          | New SQL migration from `apps/api/src/db/schema.ts`                    |
| `mise run db:reset`             | Wipe and re-create the local database                                 |
| `mise run security`             | Scan the lockfile for known vulnerabilities                           |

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
- `evals/dictionary-topics/` words of five languages with the accepted Topics of «Словарь», and the manual, paid `mise run eval:dictionary-topics`, which lists each word the Tutor puts elsewhere ([ADR 0031](docs/adr/0031-fixed-topics-of-the-dictionary.md))
- `evals/norm-check/` the manual, paid `mise run eval:norm-price`: the price that the check by the language norm adds to a lesson, on a copy of real lessons, and which model fixes the two examples of the request ([ADR 0064](docs/adr/0064-local-variants-follow-one-protocol.md))
- `evals/reply/` replies to questions in Spanish, German and Serbian, and the manual, paid `mise run eval:reply`, which fails when the Tutor of «Ответьте собеседнику» judges one of them wrong ([ADR 0072](docs/adr/0072-a-right-answer-has-more-than-one-wording.md))
- `.dependency-cruiser.cjs` the layer rules of `apps/api/src` and `apps/web/src`: code sits in `scopes/<scope>` folders named after the scopes of the map, and the code check fails on a deep import, a cycle and the other broken layers ([ADR 0011](docs/adr/0011-scopes-and-layer-control.md)); `mise run architecture:graph` writes a report of the scopes

Work happens on branches and pull requests; see `.claude/rules/git-workflow.md`.

Work on Bluepen arrives as requests through the Polymath pipeline: the operator files a request with the `/new-request` command, and agents write the code and tests, review them and merge.

The pipeline's agents work in a dedicated workspace image, built from `.devcontainer/workspace.Dockerfile`, and run the quick `mise run check:affected` in it before they finish; `docs/adr/0007-workspace-image.md` explains why the image exists. CI and the merge run the full `mise run check` ([ADR 0016](docs/adr/0016-quick-check.md)).

The full `mise run check` scans the git history for secrets (Betterleaks). Keep secrets only in `.dev.vars` or in Wrangler secrets, never in tracked files.

`mise run security` scans `pnpm-lock.yaml` for known vulnerabilities (OSV). CI runs this scan once a week and whenever the lockfile changes.

## Продакшн

Production runs on the product owner's Mac with Docker Compose. It serves the web app and the API together, with no Cloudflare account and no domain. The reasons are in `docs/adr/0009-production-on-the-owners-mac.md`. The compose file is `deploy/compose.yaml`. It starts six services: HTTPS in front (Caddy), the app (web and API), the worker, the file storage (Garage), the updater (Watchtower) and the backup service. Two more, `garage-init` and `tinyasr-init`, run once and stop. `tinyasr-init` fills the volume `airepetitor-tinyasr` with the TinyASR models and checks their checksums. The worker starts after it succeeds and reads the models from the volume.

**Address:** `https://repetitor.local` on the same Wi-Fi. See "Адрес" and "HTTPS" below.

### First start

1. Install Docker Desktop and [mise](https://mise.jdx.dev). In Docker Desktop, turn on "Start Docker Desktop when you sign in to your computer".

2. Create the secrets file. The file stays outside the repository, and only you can read it:

   ```sh
   mkdir -p ~/.config/airepetitor
   cp deploy/prod.env.example ~/.config/airepetitor/prod.env
   chmod 600 ~/.config/airepetitor/prod.env
   ```

3. Fill in `~/.config/airepetitor/prod.env`. Make `BETTER_AUTH_SECRET` and `WORKER_TOKEN` with `openssl rand -hex 32`. Take `DEEPINFRA_API_KEY` from your DeepInfra account and `OPENAI_API_KEY` from your OpenAI account. Set `BETTER_AUTH_URL` and `BETTER_AUTH_TRUSTED_ORIGINS` as the section "Адрес" says. For the file storage, make three more secrets: `GARAGE_RPC_SECRET` and `S3_SECRET_ACCESS_KEY` with `openssl rand -hex 32`, and `S3_ACCESS_KEY_ID` with `echo "GK$(openssl rand -hex 12)"`. Leave `S3_ENDPOINT` and `S3_PUBLIC_ENDPOINT` empty for now (see "Where things live").

4. Start production with `mise run prod:up`. Docker pulls the images, which takes a few minutes the first time.

5. Check it with `mise run prod:status`. When the app is "healthy", open the address and create the first account. Garage must be "healthy" too, and `garage-init` and `tinyasr-init` must have exited with code 0. On the first start Docker builds the small images of both, and `tinyasr-init` downloads the models, so the worker starts a little later.

The images are `ghcr.io/azatkhairutdinov/airepetitor-app` and `ghcr.io/azatkhairutdinov/airepetitor-worker`. They are public, so no login is needed. The tags are `main` (the newest) and `sha-<commit>`. `.github/workflows/publish.yml` builds and pushes both after the `check` of a `main` commit is green.

### Commands

- `mise run prod:up` starts production, or applies a changed `prod.env` or compose file. It is safe to run again.
- `mise run prod:status` shows the services and the answer of the health check at `https://repetitor.local/health`.
- `mise run prod:logs` shows the last 100 lines of every service and follows new lines.
- `docker compose -f deploy/compose.yaml logs -f app` follows the log of one service (`app`, `worker`, `garage`, `garage-init`, `tinyasr-init`, `watchtower` or `backup`).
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

### The Tutor's cabinet

To open the Tutor's cabinet to a person, run this command with the e-mail of their account. You can run it before or after the person signs up:

```sh
mise run tutor:grant name@example.com --prod
```

### A new password

To set a new password for a person, run this command with their e-mail or their login:

```sh
mise run password:set name@example.com --prod
```

The command asks for the password two times and does not show it. It needs the packages of the repository on the Mac (`pnpm install`).

Without `--prod`, both commands write to the local database of `mise run dev`.

### Restore of a copy

Every day at 03:15 the backup service writes `airepetitor-<time>.tar.gz` into `~/Backups/airepetitor` and keeps the 5 newest days. For the seconds of the copy it stops the app and Garage.

1. List the copies with `ls ~/Backups/airepetitor`.

2. Stop the app, the worker and Garage with `docker compose -f deploy/compose.yaml stop app worker garage`.

3. Put the copy back. Replace the name in `ARCHIVE`. The command first saves the data it replaces as `before-restore-<time>.tar.gz` in the same folder. Remove that file yourself when you no longer need it.

   ```sh
   docker run --rm -e ARCHIVE=airepetitor-<time>.tar.gz \
     -v airepetitor-data:/data -v airepetitor-s3:/s3 -v ~/Backups/airepetitor:/archive \
     --entrypoint sh offen/docker-volume-backup:v2.43.0 -c '
       set -e
       tar -czf "/archive/before-restore-$(date +%Y-%m-%dT%H-%M-%S).tar.gz" -C / data s3
       mkdir /tmp/copy && tar -xzf "/archive/$ARCHIVE" -C /tmp/copy
       find /data -mindepth 1 -delete
       cp -a /tmp/copy/backup/data/. /data/
       chown -R 10001:10001 /data
       if [ -d /tmp/copy/backup/s3 ]; then
         find /s3 -mindepth 1 -delete
         cp -a /tmp/copy/backup/s3/. /s3/
       fi'
   ```

4. Start production with `mise run prod:up`, then check `mise run prod:status`.

The copy holds the databases and the uploaded files, not the state of running workflows. The command above puts back the volume `airepetitor-data` (`backup/data`) and the volume `airepetitor-s3` (`backup/s3`, the files in Garage). A copy made before Garage has no `backup/s3`, and the command then leaves `airepetitor-s3` as it is. It also holds the HTTPS authority in `backup/caddy-data`. The command above leaves the authority alone. Restore it only if the volume `airepetitor-caddy-data` is lost; otherwise every device must trust a new one.

### Where things live

- **Databases:** the Docker volume `airepetitor-data`, with `v3/d1` inside.
- **Files of Materials:** Garage, the S3-compatible file storage ([ADR 0014](docs/adr/0014-garage-file-storage.md)), in the Docker volume `airepetitor-s3`. The browser reaches it through `https://repetitor.local/s3`; no other port is open, and a request without a valid signature gets 403. Check it with `curl -s -o /dev/null -w '%{http_code}\n' https://repetitor.local/s3/airepetitor-files/x`, which prints 403.
- **Files stored before Garage:** the folder `v3/r2` of the volume `airepetitor-data`. The app keeps using it until `S3_ENDPOINT` and `S3_PUBLIC_ENDPOINT` are set in `prod.env` (`http://garage:3900` and `https://repetitor.local/s3`). Move those files into Garage first, as "Moving the old files to Garage" below says: after the switch the app reads and writes only Garage.
- **HTTPS authority and certificates:** the Docker volume `airepetitor-caddy-data`.
- **Daily copies:** `~/Backups/airepetitor`. To use another folder, set `BACKUP_DIR` when you run `mise run prod:up`.
- **Secrets:** `~/.config/airepetitor/prod.env`. Never put it in the repository.
- **Logs:** inside Docker. Read them with `mise run prod:logs`.

Do not delete `prod.env`: its `BETTER_AUTH_SECRET` signs sessions and file links, and a new one logs everybody out. Do not run `docker volume rm airepetitor-data` or `docker volume rm airepetitor-s3`: they delete the data and the files. Do not remove the volume `airepetitor-caddy-data` either: every device would have to trust a new authority.

### Moving the old files to Garage

Do this once, to keep the Materials that were uploaded before Garage. It uses ready tools only: `wrangler` reads each file out of the old folder `v3/r2`, and the official `amazon/aws-cli` image puts it into Garage. Nothing changes or deletes the old folder. On the owner's Mac this was done on 2026-12-16 (12 files).

1. Check that Garage is "healthy" and that `garage-init` exited with code 0 (`mise run prod:status`). Make a copy (`docker compose -f deploy/compose.yaml exec -T backup backup`) and stop the app and the worker (`docker compose -f deploy/compose.yaml stop app worker`).

2. List the keys of the files from the database with `wrangler`, turn them into lines with `jq`, and read each file into a scratch folder `$DIR` (any empty folder, mode 777):

   ```sh
   IMG=$(docker inspect -f '{{.Config.Image}}' airepetitor-app-1)
   docker run --rm --entrypoint sh -v airepetitor-data:/data "$IMG" -c 'cd /app/apps/api && /app/node_modules/.bin/wrangler d1 execute DB --local --persist-to /data --config wrangler.prod.toml --json --command "select original_key k, mime_type m from source union all select text_key, null from source_text where text_key is not null union all select audio_key, null from source_text where audio_key is not null"' > "$DIR/keys.json"
   jq -r '.[0].results[] | [.k, (.m // "")] | @tsv' "$DIR/keys.json" > "$DIR/keys.tsv"
   docker run --rm --entrypoint sh -v airepetitor-data:/data -v "$DIR":/out "$IMG" -c '
     cd /app/apps/api
     while IFS="$(printf "\t")" read -r k m; do
       mkdir -p "/out/files/$(dirname "$k")"
       /app/node_modules/.bin/wrangler r2 object get "airepetitor-files/$k" --local --persist-to /data --config wrangler.prod.toml --file "/out/files/$k" >/dev/null || echo "missing $k"
     done < /out/keys.tsv'
   ```

   A `missing` key belongs to an upload that never finished; it has no file. Delete its empty file from `$DIR/files`.

3. Put the files into Garage with the key of `prod.env`. Garage 1.0 refuses the checksums newer `aws-cli` sends by default, so ask for them only when required:

   ```sh
   docker run --rm --network airepetitor_default --env-file ~/.config/airepetitor/prod.env \
     -e AWS_REQUEST_CHECKSUM_CALCULATION=when_required -e AWS_RESPONSE_CHECKSUM_VALIDATION=when_required \
     -v "$DIR":/in:ro --entrypoint bash amazon/aws-cli:2.32.0 -c '
       export AWS_ACCESS_KEY_ID="$S3_ACCESS_KEY_ID" AWS_SECRET_ACCESS_KEY="$S3_SECRET_ACCESS_KEY" AWS_DEFAULT_REGION="$S3_REGION"
       while IFS="$(printf "	")" read -r k m; do [ -s "/in/files/$k" ] || continue
         aws s3 cp "/in/files/$k" "s3://$S3_BUCKET/$k" --endpoint-url http://garage:3900 ${m:+--content-type "$m"} --only-show-errors
       done < /in/keys.tsv
       aws s3 ls "s3://$S3_BUCKET/" --recursive --endpoint-url http://garage:3900 --summarize | tail -2'
   ```

   Compare the total size with the size of `$DIR/files`.

4. In `~/.config/airepetitor/prod.env`, set `S3_ENDPOINT=http://garage:3900` and `S3_PUBLIC_ENDPOINT=https://repetitor.local/s3`. Start production with `mise run prod:up`, then check `mise run prod:status`, and open the Materials.

Keep the old folder `v3/r2` until you are sure that the Materials work. Nothing deletes it.

### Verb forms

The app builds the tables of Spanish, English, Serbian, French and German verbs from files in the file storage ([ADR 0051](docs/adr/0051-the-app-stores-a-table-for-each-verb.md), [ADR 0055](docs/adr/0055-the-window-shows-english-verbs-as-a-row-and-cards.md), [ADR 0056](docs/adr/0056-french-and-german-take-the-table-by-person.md), [ADR 0057](docs/adr/0057-the-window-of-a-serbian-verb.md)). With no files of a language, each of its verbs in «Словарь» stays on the Team page «Глаголы без таблицы».

Do this after the first version with these tables reaches production. Do it again after a change of the sources or of a file `scripts/verb-corrections.<language>.json`. Do it also for the first version with English, Serbian, French or German tables.

1. Wait until the updater runs the new app image, or run `docker compose -f deploy/compose.yaml pull app`.

2. Build the files and put them into Garage. The command builds the files of all five languages; `--language <code>`, such as `--language fr`, builds one. It downloads the sources once and keeps them in the cache folder.

   ```sh
   mkdir -p ~/.cache/airepetitor/verbs
   docker compose -f deploy/compose.yaml run --rm --no-deps --entrypoint node \
     -v "$HOME/.cache/airepetitor/verbs:/cache" app scripts/build-verbs.ts --cache /cache
   ```

3. Restart the app with `docker compose -f deploy/compose.yaml restart app`. The app then tries each missing verb again.

If `S3_ENDPOINT` is empty in `prod.env`, the files must go into the volume `airepetitor-data`. Stop the app first and add `--persist-to /data` to the command of step 2. Then start the app with `mise run prod:up`.

kaikki.org replaces its file from time to time. If the command says that the file has another date, put the kept copy into the cache folder. To take the new file, add `--newer`.

A French or German verb gets no table while the two sources give different forms of it. The Team page names the cell and both forms. To put it right, a person adds a line to `scripts/verb-corrections.fr.json` or `scripts/verb-corrections.de.json`, such as `{"verb": "dire", "row": "imperative", "index": 2, "right": "dites"}`. The file `differences.<language>.tsv` in the cache folder names the row and the number of each cell. After the merge of that change, do steps 1 to 3 again ([ADR 0056](docs/adr/0056-french-and-german-take-the-table-by-person.md)).

For dev, run `node scripts/build-verbs.ts` once.

### What the Mac needs

- **Docker Desktop must run.** It must start at login (step 1 of the first start). The services restart with it.
- **Stay logged in after a reboot.** Docker Desktop starts when you log in, not when the Mac boots. With FileVault on, macOS cannot log in automatically. After a reboot, enter the password once. Until then production is down.
- **Stay awake.** A sleeping Mac answers nobody. On power, run `sudo pmset -c sleep 0` yourself.
- **The same network.** The Learners' devices must be on the Mac's Wi-Fi.

## Адрес

Learners open `https://repetitor.local`. The name comes from the Mac's own computer name, and macOS announces it with Bonjour. No script of ours does it.

1. Set the name once with `sudo scutil --set LocalHostName repetitor`. Check it with `scutil --get LocalHostName`. If another device on the network already uses `repetitor`, macOS adds a number to the name. Then rename one of them.
2. In `~/.config/airepetitor/prod.env`, set `BETTER_AUTH_URL=https://repetitor.local` and `BETTER_AUTH_TRUSTED_ORIGINS=https://repetitor.local,http://repetitor.local`. The second address is needed because `wrangler dev` behind Caddy hands the sign-in an `http` origin; no page is served over `http`, Caddy redirects it.
3. Run `mise run prod:up` to apply the change.

The certificate names only `repetitor.local`, so an address with the network number gives a certificate warning. A device must find the name with Bonjour; iPhones, iPads, Macs and recent Windows and Android do.

## HTTPS

Caddy (`deploy/Caddyfile`) answers on ports 443 and 80 and sends plain `http://` to `https://`. It makes the certificate from its own local authority and renews it by itself. The reasons are in `docs/adr/0012-https-with-caddy-local-ca.md`.

Each device trusts the authority once. Until then the browser warns that the connection is not private.

1. Copy the authority's certificate out of the container:

   ```sh
   docker compose -f deploy/compose.yaml cp caddy:/data/caddy/pki/authorities/local/root.crt ~/Desktop/repetitor-ca.crt
   ```

2. **On the Mac:** run `sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain ~/Desktop/repetitor-ca.crt`. Firefox keeps its own list: import the file there in Settings → Privacy & Security → Certificates.

3. **On an iPhone or iPad:** send the file with AirDrop and install the profile in Settings → Profile Downloaded. Then turn the authority on in Settings → General → About → Certificate Trust Settings.

4. **On Android:** copy the file to the phone and install it in Settings → Security → Encryption & credentials → Install a certificate → CA certificate.

The authority is valid for 10 years and lives in the volume `airepetitor-caddy-data`, which the daily copy includes.
