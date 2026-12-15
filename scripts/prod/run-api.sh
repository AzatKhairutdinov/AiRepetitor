#!/usr/bin/env bash
# The production API service (started by launchd, restarted when it stops).
# Waits for the first release, then runs the Worker from `current` on :8080.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
support="$HOME/Library/Application Support/AiRepetitor"
config="$HOME/.config/airepetitor"
mise="${MISE:-mise}"

while [ ! -d "$support/current/apps/api" ]; do
  sleep 5
done

# mise reads the tool versions of the release, so it runs from there, and the release must be trusted.
"$mise" trust --quiet "$support/current" || true
cd "$support/current"

ip=$(bash "$here/lan-ip.sh")
# The vars file stays out of the command line and the release; the release only links it.
"$mise" exec node -- node "$here/cli.ts" api-vars "$config/prod.vars" "$ip" "$config/api.vars"
echo "$ip" > "$config/api.ip"
ln -sfn "$config/api.vars" apps/api/.dev.vars

cd apps/api
exec "$mise" exec node pnpm -- pnpm exec wrangler dev --config wrangler.prod.toml --local \
  --ip 0.0.0.0 --port 8080 --persist-to "$support/state"
