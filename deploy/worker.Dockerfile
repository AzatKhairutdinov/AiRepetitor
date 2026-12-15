# Production image of the processing worker: the compiled worker, the pdfium library, ffmpeg
# and pandoc. Unlike apps/worker/docker/Dockerfile (a development image that builds the mounted
# repo at run time), this image holds the build and can be pulled and run as it is.
# Build it from the repository root: `docker build -f deploy/worker.Dockerfile .`
# The build context is cut down by deploy/worker.Dockerfile.dockerignore.

# --- pdfium: the same pinned release and checksums as the worker's tests use ---
FROM rust:1.100.0-slim-bookworm AS pdfium

# perl brings shasum, which install-pdfium.sh needs to check the download.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl perl \
  && rm -rf /var/lib/apt/lists/*

COPY apps/worker/scripts/install-pdfium.sh /install-pdfium.sh
RUN PDFIUM_DIR=/pdfium bash /install-pdfium.sh

# --- the compiled worker ---
FROM rust:1.100.0-slim-bookworm AS build

WORKDIR /repo
# Cargo.toml names ../../LICENSE as the license file.
COPY LICENSE ./LICENSE
COPY apps/worker ./apps/worker
RUN cargo build --release --locked --manifest-path apps/worker/Cargo.toml

# --- runtime ---
# Same Debian release as the build stage, so the worker meets the glibc it was linked against.
FROM debian:bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates ffmpeg pandoc \
  && rm -rf /var/lib/apt/lists/* \
  && useradd --create-home --uid 10001 worker \
  && mkdir -p /var/log/airepetitor /usr/local/lib/airepetitor \
  && chown worker /var/log/airepetitor

COPY --from=pdfium /pdfium/libpdfium.so /usr/local/lib/airepetitor/libpdfium.so
COPY --from=build /repo/apps/worker/target/release/airepetitor-worker /usr/local/bin/airepetitor-worker

# The worker reads these two paths from the environment (apps/worker/src/config.rs).
# API_URL, WORKER_TOKEN and DEEPINFRA_API_KEY have no default here: set them at run time.
ENV PDFIUM_LIBRARY=/usr/local/lib/airepetitor/libpdfium.so \
    LOG_DIR=/var/log/airepetitor

USER worker
ENTRYPOINT ["airepetitor-worker"]
