# One check environment for the agents, CI and the operator

The full check (`mise run check`) ran in three places. The pipeline agents and CI ran it inside the workspace image (`.devcontainer/workspace.Dockerfile`, [ADR 0007](0007-workspace-image.md)), but each started the container in its own way, and the operator ran it straight on an Intel Mac, where the browser, the fonts and ffmpeg differ. A check that passed on the Mac could fail in CI, and the Mac could not make screenshot references at all.

Now one file says how the environment starts: `.devcontainer/devcontainer.json`. It names the image, the shared memory Chromium needs, the pnpm store mount and the variables. The Dev Containers CLI reads it, so nothing of ours starts containers.

- **CI** builds the image with its cache and token, then runs `devcontainer up` and `devcontainer exec … mise run check`.
- **The operator** runs `mise run check:container`. It starts the same container on the working tree, uncommitted changes included, and lays Docker volumes over the folders that hold platform builds (`node_modules` of each package, `apps/worker/target`, `.nx`), so the Mac's macOS builds never enter the Linux container. The container and its volumes stay between runs.
- **The pipeline agents** build the same Dockerfile (the workspace settings of Polymath), and run `mise run check` inside it.

**Why volumes and not a clone:** the working tree holds macOS builds that do not run on Linux. The first version checked a clone of the commit, which took a dozen lines of our own shell (clone, fetch, checkout). Volumes given with the CLI's own `--mount` keep the Linux builds apart with no code of ours. `devcontainer.json` fixes the workspace path at `/workspace` so the volume targets are known. CI does not use the volumes: there the tree is a fresh checkout on Linux, and `actions/cache` keeps the Rust build.

**Why the CLI comes from mise:** `npm:@devcontainers/cli` in `mise.toml` pins one version for the Mac and for CI.

**Consequences:**

- The checks agree: a failure in `check:container` is the failure CI would show.
- `check:container` checks the working tree as it is, uncommitted changes included.
- The image is built in two ways (Polymath and the CLI) from one Dockerfile; the run settings live only in `devcontainer.json`.
