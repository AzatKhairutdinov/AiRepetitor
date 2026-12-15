# The workspace image of the pipeline's agents: the system packages `mise run check` needs on Linux
# and the toolchain of mise.toml (Node, pnpm, Rust, the check tools), baked in at build time.
# Build it from the repository root (`docker build -f .devcontainer/workspace.Dockerfile .`) and
# rebuild it after each change of mise.toml. The pipeline adds its agent user on top.
FROM debian:trixie-slim

ARG MISE_VERSION=v2026.12.7

RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      build-essential ca-certificates curl ffmpeg git jq libatomic1 make pkg-config procps ripgrep \
 && rm -rf /var/lib/apt/lists/* \
 && curl -fsSL https://mise.run | MISE_VERSION="$MISE_VERSION" MISE_INSTALL_PATH=/usr/local/bin/mise sh

# One shared tool folder for every user. The shims on PATH pick the versions of the mise.toml
# nearest to the working directory, wherever the workspace is mounted, so `/` is trusted.
ENV MISE_DATA_DIR=/opt/mise \
    MISE_CACHE_DIR=/opt/mise/cache \
    MISE_STATE_DIR=/opt/mise/state \
    MISE_TRUSTED_CONFIG_PATHS=/ \
    MISE_YES=1 \
    RUSTUP_HOME=/opt/mise/rustup \
    CARGO_HOME=/opt/mise/cargo \
    PATH=/opt/mise/shims:$PATH

# Login shells rebuild PATH from /etc/profile, so they get the same settings from here.
RUN printf '%s\n' \
      'export MISE_DATA_DIR=/opt/mise MISE_CACHE_DIR=/opt/mise/cache MISE_STATE_DIR=/opt/mise/state' \
      'export MISE_TRUSTED_CONFIG_PATHS=/ RUSTUP_HOME=/opt/mise/rustup CARGO_HOME=/opt/mise/cargo' \
      'case ":$PATH:" in *:/opt/mise/shims:*) ;; *) export PATH="/opt/mise/shims:$PATH" ;; esac' \
      'export PLAYWRIGHT_BROWSERS_PATH=/opt/playwright' \
    > /etc/profile.d/mise.sh

# The optional secret `github_token` lifts the GitHub rate limit for the tools mise downloads from
# GitHub. Without it the build still works. The token stays out of the image layers.
WORKDIR /tmp/toolchain
COPY mise.toml ./
RUN --mount=type=secret,id=github_token,required=false \
    if [ -s /run/secrets/github_token ]; then GITHUB_TOKEN="$(cat /run/secrets/github_token)"; export GITHUB_TOKEN; fi \
 && mise install \
 && chmod -R a+rwX /opt/mise
# The screenshot tests' browser and fonts, from the script CI runs too. It runs here, next to
# mise.toml, so the npx shim finds the Node version of the layer above.
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/playwright
COPY scripts/install-screenshot-browser.sh ./
RUN bash install-screenshot-browser.sh \
 && chmod -R a+rX /opt/playwright
WORKDIR /
RUN rm -rf /tmp/toolchain
