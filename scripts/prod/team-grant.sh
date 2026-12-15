#!/usr/bin/env bash
# Gives the "team" role to an account in the production database: scripts/prod/team-grant.sh <email>
# Checks the email, sets the role, shows the account. It works on `state` of production only and never
# touches the development database.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
support="$HOME/Library/Application Support/AiRepetitor"
state="$support/state"
mise="${MISE:-mise}"

# mise reads the tool versions of the repository, and launchd starts a script in /.
cli() ( cd "$here" && "$mise" exec node -- node cli.ts "$@" )

email="${1:?usage: mise run prod:team:grant <email>}"
# An email that fails the check stops here, before anything changes.
sql=$(cli team-grant-sql "$email") || exit 1

if [ ! -d "$support/current/apps/api" ]; then
  echo "Production has no release yet. Run: mise run prod:deploy" >&2
  exit 1
fi
if [ ! -d "$state/v3/d1" ]; then
  echo "Production has no database yet. Run: mise run prod:deploy" >&2
  exit 1
fi

out=$(mktemp)
trap 'rm -f "$out"' EXIT

"$mise" trust --quiet "$support/current" || true
cd "$support/current/apps/api"
"$mise" exec node pnpm -- pnpm exec wrangler d1 execute DB --local --persist-to "$state" \
  --config wrangler.prod.toml --json --command "$sql" >"$out"

cli team-grant-report "$email" "$out"
