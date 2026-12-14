# The workspace image of the pipeline's agents: the system packages `mise run check` needs on Linux.
# mise installs the toolchain itself (mise.toml); the pipeline adds its agent user on top.
FROM debian:trixie-slim

ARG MISE_VERSION=v2026.12.7

RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      build-essential ca-certificates curl ffmpeg git jq libatomic1 make pkg-config procps ripgrep \
 && rm -rf /var/lib/apt/lists/* \
 && curl -fsSL https://mise.run | MISE_VERSION="$MISE_VERSION" MISE_INSTALL_PATH=/usr/local/bin/mise sh
