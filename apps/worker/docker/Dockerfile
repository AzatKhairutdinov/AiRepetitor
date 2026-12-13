# Local worker in Linux, for machines where ffmpeg cannot be installed (an Intel Mac, see
# README). ffmpeg and pandoc come from Debian, as in CI. The repo is mounted at run time,
# so `mise run worker:docker` always builds the current code.
FROM rust:1.100.0-slim-bookworm

RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg pandoc perl ca-certificates curl \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /repo
