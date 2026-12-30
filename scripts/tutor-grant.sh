#!/usr/bin/env bash
# Opens the Tutor's cabinet to the account with an e-mail, before or after its sign-up:
# scripts/tutor-grant.sh <email> [--prod]. Without --prod it writes to the local D1.
set -euo pipefail
usage="usage: mise run tutor:grant <email> [--prod]"
email="${1:?$usage}"
where="${2:-}"
if [[ ! "$email" =~ ^[^\'[:space:]]+@[^\'[:space:]]+$ ]]; then
  echo "not an email: $email" >&2
  exit 1
fi
# The app compares this table with the e-mail of an account in lower case.
sql="INSERT OR IGNORE INTO tutor_access (email) VALUES (lower('$email')); SELECT email FROM tutor_access WHERE email = lower('$email');"
if [[ "$where" == "--prod" ]]; then
  docker compose -f deploy/compose.yaml exec -w /app/apps/api app /app/node_modules/.bin/wrangler \
    d1 execute DB --local --persist-to /data --config wrangler.prod.toml --command "$sql"
elif [[ -z "$where" ]]; then
  cd apps/api
  pnpm exec wrangler d1 execute DB --local --command "$sql"
else
  echo "$usage" >&2
  exit 1
fi
