# One check environment for the agents, CI and the operator

The full check (`mise run check`) ran in three places. The pipeline agents and CI ran it inside the workspace image (`.devcontainer/workspace.Dockerfile`, [ADR 0007](0007-workspace-image.md)), but each started the container in its own way, and the operator ran it straight on an Intel Mac, where the browser, the fonts and ffmpeg differ. A check that passed on the Mac could fail in CI, and the Mac could not make screenshot references at all.

Now one file says how the environment starts: `.devcontainer/devcontainer.json`. It names the image, the shared memory Chromium needs, the pnpm store mount and the variables. The Dev Containers CLI reads it, so nothing of ours starts containers.

- **CI** builds the image with its cache and token, then runs `devcontainer up` and `devcontainer exec … mise run check`.
- **The operator** runs `mise run check:container [ref]`. It checks a commit in a separate clone under `~/.cache/airepetitor/check`, so the Mac's own `node_modules` and Rust build never enter the Linux container, and the container stays between runs.
- **The pipeline agents** build the same Dockerfile (the workspace settings of Polymath), and run `mise run check` inside it.

**Why a clone and not the working tree:** the working tree holds macOS builds (`node_modules`, `apps/worker/target`) that do not run on Linux. A clone gets its own Linux builds and keeps them, and the commit it checks is exactly what CI would see.

**Why the CLI comes from mise:** `npm:@devcontainers/cli` in `mise.toml` pins one version for the Mac and for CI.

**Consequences:**

- The checks agree: a failure in `check:container` is the failure CI would show.
- `check:container` checks commits only; uncommitted changes are not in it.
- The image is built in two ways (Polymath and the CLI) from one Dockerfile; the run settings live only in `devcontainer.json`.
