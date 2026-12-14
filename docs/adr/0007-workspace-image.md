# One workspace image for the pipeline's agents

The pipeline's agents work and run `mise run check` in a container built from `.devcontainer/workspace.Dockerfile`: Debian with the system packages the check needs (a C toolchain for the Rust builds, `libatomic1` for mise's Node, ffmpeg for the worker's recording tests) and mise. The toolchain itself still comes from `mise.toml`, so developers, CI and agents run the same versions.

**Why:** the pipeline's generic image has no C compiler, no `libatomic1` and no root, so `mise run check` could not run there.

**Considered options:** installing the missing pieces in the workspace's prepare script without root (fragile, and a compiler cannot be installed that way); running the check only in CI (agents would learn of a red check only after opening the pull request).

The workspace of the "app" client runs at size medium (2 CPU), so that two `mise run check` runs can go at the same time on a developer's Mac.
