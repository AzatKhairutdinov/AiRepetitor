# Environments on the owner's Mac

There are three environments, and each command touches only one of them.

| Environment | Start                                              | Data                                                        | Secrets                          |
| ----------- | -------------------------------------------------- | ----------------------------------------------------------- | -------------------------------- |
| Production  | `mise run prod:up` (`deploy/compose.yaml`)         | Docker volumes `airepetitor-data`, `airepetitor-caddy-data` | `~/.config/airepetitor/prod.env` |
| Dev         | `mise run dev` (ports 5173 and 8787)               | `apps/api/.wrangler` (no real data; recreated on start)     | `.dev.vars`                      |
| Test        | `mise run check`, `mise run check:container [ref]` | throwaway D1 and R2 of `@cloudflare/vitest-plugin`          | none                             |

- The rules for production are in `.claude/rules/production.md`.
- The test environment is the workspace image (`.devcontainer/devcontainer.json`, ADR 0013). CI and the pipeline agents run the check in it; on the Mac, `mise run check:container` does. Use it for anything that needs Linux, Chromium or ffmpeg: the Mac is an Intel Mac, Homebrew's ffmpeg does not install, and screenshot references only match when made in the image.
- The self-hosted delivery pipeline (Polymath) runs in the same Docker. It holds no data of the app. Its agent containers build `.devcontainer/workspace.Dockerfile`.
- Docker Desktop has 10 CPUs and 8 GB of memory. Resource Saver never starts, because production and the pipeline always run containers.
- A weekly launchd job outside the repository trims the Docker build cache and `apps/worker/target`. It never touches volumes, images or the pipeline's own Docker.
