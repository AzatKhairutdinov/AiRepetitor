# The one-time step of the TinyASR models (apps/worker/scripts/install-tinyasr-models.sh). The script
# needs bash, curl, gzip and shasum (from perl). Compose builds this image on the first start.
# The models are GPL-3.0-or-later and must not go into the worker image (ADR 0010): this image holds
# only the tools, and the script puts the models in a volume.
FROM debian:bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl perl \
  && rm -rf /var/lib/apt/lists/*
