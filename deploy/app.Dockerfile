# Production image of the web app and its API. Build it from the repository root:
#   docker build -f deploy/app.Dockerfile -t airepetitor-app .
# The image holds the built web pages and the API (run by `wrangler dev --local`, as on the owner's
# Mac before). The secrets come from the environment when the container starts; none is in the image.
# The state (database and files) lives in /data. Mount a volume there to keep it.
# NODE_VERSION and PNPM_VERSION follow mise.toml.

ARG NODE_VERSION=26

FROM node:${NODE_VERSION}-bookworm-slim AS build
ARG PNPM_VERSION=12.23.0
RUN npm install --global "pnpm@${PNPM_VERSION}"
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile
WORKDIR /app/apps/web
RUN pnpm exec vite build

FROM node:${NODE_VERSION}-bookworm-slim
# Debian, not Alpine: the local runtime of wrangler (workerd) needs glibc.
# workerd refuses to start without the system CA certificates (its outbound TLS for the model API).
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --create-home --uid 10001 app \
 && mkdir /data \
 && chown app:app /data
WORKDIR /app
COPY --from=build --chown=app:app /app /app
COPY --chmod=755 deploy/app-entrypoint.sh /usr/local/bin/app-entrypoint

ENV CI=true \
    WRANGLER_SEND_METRICS=false

USER app
VOLUME /data
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=90s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:8080/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]

ENTRYPOINT ["app-entrypoint"]
