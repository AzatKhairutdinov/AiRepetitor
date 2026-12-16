# One workspace image for the pipeline's agents

The pipeline's agents work and run `mise run check` in a container built from `.devcontainer/workspace.Dockerfile`: Debian with the system packages the check needs (a C toolchain for the Rust builds, `libatomic1` for mise's Node, ffmpeg for the worker's recording tests) and mise. The image also installs the toolchain of `mise.toml` (Node, pnpm, Rust with cargo and the check tools) when it is built, so a fresh workspace runs `pnpm install`, the agent and `mise run check` without extra setup. `mise.toml` stays the only source of versions, so developers, CI and agents run the same versions. The image also carries Chromium headless shell and a fixed set of fonts for the screenshot tests.

**Design:**

- `mise install` writes into one shared folder, `/opt/mise`, that all users can read and write. `RUSTUP_HOME` and `CARGO_HOME` point into it too.
- The mise shims (`/opt/mise/shims`) are on `PATH` through `ENV` for every process and through `/etc/profile.d/mise.sh` for login shells. A shim reads the `mise.toml` nearest to the working directory, so a branch that changes a version installs it on first use.
- `MISE_TRUSTED_CONFIG_PATHS=/` trusts the project's `mise.toml` wherever the workspace is mounted.
- The build accepts an optional secret `github_token` (`docker build --secret id=github_token,...`) for the GitHub rate limit of the tools that mise downloads from GitHub. The build works without it, and the token stays out of the image.
- Chromium headless shell of the pinned Playwright version and the fonts `fontconfig`, `fonts-liberation`, `fonts-noto-core` come from `scripts/install-screenshot-browser.sh`, run by the image build. The browser lives in `/opt/playwright` (`PLAYWRIGHT_BROWSERS_PATH`, also in `/etc/profile.d/mise.sh`), readable by every user.
- `.devcontainer/devcontainer.json` names the build file and the repository root as the build context. The build needs the root because the image copies `mise.toml`.

The operator builds the image from the repository root and rebuilds it after each change of `mise.toml`. The tasks live in `.config/mise/conf.d/tasks.toml`, which the image does not copy, so a change of a task needs no new image. The workspace's prepare script reduces to `pnpm install --frozen-lockfile`.

**Why:** the pipeline's generic image has no C compiler, no `libatomic1` and no root, so `mise run check` could not run there.

**Considered options:** installing the missing pieces in the workspace's prepare script without root (fragile, and a compiler cannot be installed that way); running the check only in CI (agents would learn of a red check only after opening the pull request). For the toolchain: installing it lazily through the shims on first use (fails offline and costs minutes in every fresh workspace); symlinks into `/usr/local/bin` (drift from `mise.toml` and a second place for versions); `mise activate` in shell rc files (misses processes that are not shells).

The workspace of the "app" client runs at size medium (2 CPU), so two checks can run at the same time on a developer's Mac.

CI runs `mise run check` inside this same image (`.github/workflows/check.yml` builds it with `docker/build-push-action` and the GitHub Actions cache), so CI and the agents share one environment and the reference screenshots match pixel for pixel.
