# Production runs on the owner's Mac, which pulls its own updates

The first production is one Mac that belongs to the product owner. It runs the API and the web app on port 8080, the extraction worker ([ADR 0003](0003-processing-worker.md)), a daily copy of the data and a deploy agent. The scripts are in `scripts/prod/`, and `mise run prod:*` starts them. The Learner opens `http://repetitor.local:8080` on the home Wi-Fi.

**Why a Mac:** the worker already runs on this Mac, the load is a few people, and the owner can see and repair the machine. A cloud account, a domain and HTTPS are not needed to learn whether the product is useful. The Worker code does not change: it runs on `wrangler dev --local`, so moving to Cloudflare later means a new config and a data import, not a rewrite.

**Why the Mac pulls and no runner pushes:** the deploy makes only outgoing calls. Every 5 minutes the deploy agent reads `main` from the public repository and asks GitHub if the `check` run of the newest commit is green. It deploys only a green commit that was not tried before. This needs no token, no open port and no self-hosted runner, and a runner on a home Mac would let any pull request run code there. The owner can also force a commit with `mise run prod:deploy <commit>`.

**Why a separate configuration:** `apps/api/wrangler.prod.toml` is not `wrangler.toml`. It binds the web build (`[assets]`), and it has no `[triggers]`, so the daily job that removes originals stays off. `[assets]` in the shared file would break `wrangler dev` and `build` where `apps/web/dist` does not exist. The same bindings must stay in both files; a test in `apps/api/src/index.test.ts` checks it. Secrets live in `~/.config/airepetitor/prod.vars`, outside the repository. A release only links it as `.dev.vars`, so a deploy never loses `BETTER_AUTH_SECRET`. Storage links are signed with that secret, so changing it breaks old links and sessions.

**How the web build is served:** one Worker answers on one address. A page request (a `GET` or `HEAD` with `Accept: text/html`) outside `/api`, `/health`, `/storage` and `/worker` goes to the web build; so does any other path that no API route answers. The build is made at each deploy with `vite build` inside the release. One address means no CORS and no second service.

**What a rollback covers:** code only. A deploy builds the release in `releases/<commit>`, copies the databases to `deploy-copies/`, applies the migrations, switches the `current` link, restarts the API and waits for `/health`. If `/health` fails, `current` goes back to the old release and the commit is marked as failed, so it is not tried again. The migrations stay, so a migration must work with the old code too. A bad migration is repaired by `mise run prod:restore`, which puts back a daily copy. A restore keeps the data it replaces as `state.before-restore-<time>` and the owner removes that folder by hand. The copy holds the databases and the uploaded files, not the state of running workflows.

**How the worker rebuilds:** the worker is Rust and takes minutes to build, so a deploy builds it only when the `apps/worker` folder of the commit differs from the running release, or when the program is missing. The build runs before anything changes, so a failed build stops the deploy. The new program is installed and the worker restarted only after `/health` passes. The worker does not stop the API, and a Material waits in the queue while the worker restarts.

**What stays out:** Cloudflare, HTTPS and an outside domain. The daily job that removes originals (cron in `wrangler.toml`) is off in production. Also out: a runner, automatic login (FileVault does not allow it) and sudo calls. The scripts never run `pmset`; the README tells the owner to do it.

**Consequences:**

- Production works only while the Mac is awake, logged in and on the same network as its users. After a reboot nothing starts until the owner logs in, because the services are LaunchAgents of that user.
- A change reaches production up to 5 minutes after its `check` run turns green on `main`.
- The owner can run and repair production alone with the six commands in the README; every script says in plain words what it did and what to do next.
- Sign-in trusts `repetitor.local`, `localhost` and the Mac's current IP. When the IP changes the name service restarts the API.
- Sign-in over plain HTTP is safe only on a network the owner trusts. Moving to an outside address needs HTTPS first; Better Auth ([ADR 0002](0002-better-auth.md)) trusts only the origins in its settings.
