#!/usr/bin/env bash
# Installs what the screenshot tests need: the fixed fonts the reference images are made with and
# Chromium headless shell of the pinned Playwright version. The workspace image and CI both run it,
# so the two make the same pictures. The browser goes to $PLAYWRIGHT_BROWSERS_PATH
# (Playwright's per-user default when unset). apt runs as root, through sudo when needed.
set -euo pipefail

# One exact version: apps/web pins the same one, or the test runner looks for another browser build.
PLAYWRIGHT_VERSION=1.66.0

as_root() { if [ "$(id -u)" -eq 0 ]; then "$@"; else sudo "$@"; fi; }

as_root apt-get update
as_root env DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
  fontconfig fonts-liberation fonts-noto-core
as_root rm -rf /var/lib/apt/lists/*

# The browser's system libraries need root; the browser itself goes where the tests will look.
as_root env "PATH=$PATH" npx -y "playwright@$PLAYWRIGHT_VERSION" install-deps chromium-headless-shell
npx -y "playwright@$PLAYWRIGHT_VERSION" install chromium-headless-shell

echo "font families:"
fc-list : family | sort -u
