#!/usr/bin/env bash
# Runs the worker in Docker against the local API: recordings work without a local ffmpeg.
# Build output, the cargo registry and pdfium live in Docker volumes, apart from the host's.
set -euo pipefail
repo=$(cd "$(dirname "$0")/../../.." && pwd)
image=airepetitor-worker-dev

docker build -q -t "$image" "$repo/apps/worker/docker" >/dev/null
exec docker run --rm --init --name airepetitor-worker \
  -v "$repo:/repo" \
  -v airepetitor-worker-target:/target \
  -v airepetitor-worker-cargo:/usr/local/cargo/registry \
  -v airepetitor-worker-pdfium:/root/.local/lib/airepetitor \
  -e CARGO_TARGET_DIR=/target \
  -e API_URL=http://host.docker.internal:8787 \
  -e LOG_DIR=/target/logs \
  "$image" bash apps/worker/scripts/dev.sh
