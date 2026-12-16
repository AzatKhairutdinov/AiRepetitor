# Production runs on the owner's Mac, which pulls its own updates

The first production is one Mac that belongs to the product owner. Docker Compose runs the services there: the API with the web app on port 8080, the extraction worker ([ADR 0003](0003-processing-worker.md)), an updater and a backup service. Later changes added HTTPS in front ([ADR 0012](0012-https-with-caddy-local-ca.md)) and the file storage ([ADR 0014](0014-garage-file-storage.md)). The compose file is `deploy/compose.yaml`, and `mise run prod:up` starts it. The Learner opens `http://repetitor.local:8080` on the home Wi-Fi.

**Why a Mac:** the worker already runs on this Mac, the load is a few people, and the owner can see and repair the machine. A cloud account, a domain and HTTPS are not needed to learn whether the product is useful. The Worker code does not change: it runs on `wrangler dev --local`, so moving to Cloudflare later means a new config and a data import, not a rewrite.

**Why ready tools replace the self-written scripts:** the first version had 23 scripts of our own for the services, the deploy, the name, the copies and the restore. Each script was code to read, test and repair. Compose, Watchtower and `offen/docker-volume-backup` do the same work, and the owner can find their documentation. What stays ours is small: the two Dockerfiles, the entrypoint of the app and the compose file.

**Why the compose file is in `deploy/`:** the folder holds everything that builds and starts production and nothing else: `compose.yaml`, the two Dockerfiles, the entrypoint and `prod.env.example`. It is not in the root, so a developer who runs `docker compose` for the workspace does not start production by mistake.

**Why the Mac pulls and no runner pushes:** the updater (Watchtower) only makes outgoing calls. Every 5 minutes it asks the image registry whether the `main` tag of the app and of the worker has a new image. If so, it pulls the image and restarts that service. This needs no token, no open port and no self-hosted runner, and a runner on a home Mac would let any pull request run code there. The images are public, so the Mac holds no credentials for the registry. A change reaches production up to 5 minutes after its image is published.

**How to roll back:** pin the previous image. The images carry two kinds of tag: `main` (the newest) and `sha-<commit>` (one per commit). `APP_TAG=sha-<commit> WORKER_TAG=sha-<commit> mise run prod:up` starts those images. The updater follows only the tag a service runs, so a pinned tag keeps its image. To follow `main` again, run `mise run prod:up` without the variables. These tag names are our assumption until the operator confirms the tags and the architectures the workflow publishes.

**Where the data lives:** the databases are in the Docker volume `airepetitor-data`, mounted at `/data` of the app (`v3/d1`). The files of Materials are in Garage, an S3-compatible server in the same compose file, in the volume `airepetitor-s3` ([ADR 0014](0014-garage-file-storage.md)); they no longer live in the R2 emulation (`v3/r2`). Files stored before that stay in `v3/r2` until they are moved. The backup service writes a daily archive of both volumes at 03:15 into a folder of the Mac and keeps 14 days. It stops the app and Garage during the copy, so the archive is consistent. A restore unpacks an archive into the volumes; the README lists the commands.

**The cron for originals stays off.** `apps/api/wrangler.prod.toml` has no `[triggers]`, so the daily job that removes originals does not run in production. The file is not `wrangler.toml` because it binds the web build (`[assets]`), and that binding would break `wrangler dev` and `build` where `apps/web/dist` does not exist. The same bindings must stay in both files; a test in `apps/api/src/index.test.ts` checks it. Secrets are in `~/.config/airepetitor/prod.env`, outside the repository. `BETTER_AUTH_SECRET` signs sessions and storage links, so changing it logs everybody out and breaks old links.

**How the web build is served:** one Worker answers on one address. A page request (a `GET` or `HEAD` with `Accept: text/html`) outside `/api`, `/health`, `/storage` and `/worker` goes to the web build; so does any other path that no API route answers. The image holds the build, made with `vite build`. One address means no CORS and no second service.

**Where the name comes from:** the name `repetitor.local` now comes from the Mac's own computer name. The owner sets it once with `sudo scutil --set LocalHostName repetitor`, and macOS announces it with Bonjour. The old name service (`dns-sd` in a script) is gone.

**What stays out:** Cloudflare and an outside domain. HTTPS came later with a local authority ([ADR 0012](0012-https-with-caddy-local-ca.md)). Also out: a runner, an automatic login (FileVault does not allow it) and sudo calls inside our code. The two sudo commands (the computer name and `pmset`) are written in the README for the owner to run.

**Consequences:**

- Production works only while Docker Desktop runs and the Mac is awake and logged in. Docker Desktop starts at login, not at boot, so after a reboot nothing starts until the owner logs in.
- There is no automatic rollback when a new image is unhealthy. The updater replaces the service and does not go back. The owner sees the problem with `mise run prod:status` and pins the previous tag.
- There is no database copy before each update. The daily copy remains, so an update that damages the data can lose up to a day of work.
- A migration must still work with the old code. The app applies migrations when it starts, and a rollback to an old image keeps them.
- The allowed sign-in addresses are not rebuilt when the Mac's network number changes. The owner edits `BETTER_AUTH_TRUSTED_ORIGINS` in `prod.env` by hand. The address with the name `repetitor.local` is not affected.
- The backup stops the app for the seconds of the copy, once a day at night.
- Sign-in over plain HTTP was safe only on a network the owner trusts; [ADR 0012](0012-https-with-caddy-local-ca.md) moved it to HTTPS. Moving to an outside address needs HTTPS first; Better Auth ([ADR 0002](0002-better-auth.md)) trusts only the origins in its settings.
