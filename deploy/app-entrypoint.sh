#!/usr/bin/env bash
# Starts the production API and web app in the container.
# 1. Writes apps/api/.dev.vars from the environment (the file is mode 600 and stays in the container).
# 2. Updates the database in /data to the newest version.
# 3. Serves the app on port 8080.
set -euo pipefail

# The paths can be changed for the test.
app=${APP_API_DIR:-/app/apps/api}
data=${DATA_DIR:-/data}
wrangler=${WRANGLER_BIN:-/app/node_modules/.bin/wrangler}

# The names the API reads (apps/api/src/env.ts). The first three must be set.
required=(BETTER_AUTH_SECRET BETTER_AUTH_URL WORKER_TOKEN)
optional=(
  DEEPINFRA_API_KEY OPENAI_API_KEY BETTER_AUTH_TRUSTED_ORIGINS
  LESSON_BASE_URL LESSON_MODEL
  TUTOR_BASE_URL TUTOR_MODEL METHODOLOGIST_BASE_URL METHODOLOGIST_MODEL
  TEXTBOOK_METHODOLOGIST_BASE_URL TEXTBOOK_METHODOLOGIST_MODEL REVISION_ROUNDS
  S3_ENDPOINT S3_PUBLIC_ENDPOINT S3_REGION S3_BUCKET S3_ACCESS_KEY_ID S3_SECRET_ACCESS_KEY
  R2_ACCOUNT_ID R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY R2_BUCKET
)

missing=()
for name in "${required[@]}"; do
  if [ -z "${!name:-}" ]; then
    missing+=("$name")
  fi
done
if [ "${#missing[@]}" -gt 0 ]; then
  echo "app: set these environment variables and start again: ${missing[*]}" >&2
  exit 1
fi

if [ ! -w "$data" ]; then
  echo "app: $data is not writable for user $(id -un). Give that user the folder, or use a volume." >&2
  exit 1
fi

umask 077
vars="$app/.dev.vars"
: >"$vars"
for name in "${required[@]}" "${optional[@]}"; do
  if [ -n "${!name:-}" ]; then
    printf '%s=%s\n' "$name" "${!name}" >>"$vars"
  fi
done
# When this start was: the app replaces at once the runs that did nothing since.
printf 'APP_STARTED_AT=%s\n' "$(date +%s)" >>"$vars"

cd "$app"
echo "app: updating the database"
"$wrangler" d1 migrations apply DB --local --persist-to "$data" --config wrangler.prod.toml

echo "app: serving on port 8080"
exec "$wrangler" dev --config wrangler.prod.toml --local --ip 0.0.0.0 --port 8080 --persist-to "$data"
