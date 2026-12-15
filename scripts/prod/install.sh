#!/usr/bin/env bash
# Installs production on this Mac: folders, secrets, the extraction worker and four LaunchAgents
# (the API on :8080, the name repetitor.local, the daily copy of the data and the deploy agent), then runs
# the first deploy.
# Safe to run again. Never calls sudo, never prints a secret.
set -euo pipefail

repo=$(cd "$(dirname "$0")/../.." && pwd)
here="$repo/scripts/prod"
support="$HOME/Library/Application Support/AiRepetitor"
config="$HOME/.config/airepetitor"
logs="$HOME/Library/Logs/AiRepetitor"
agents="$HOME/Library/LaunchAgents"
domain="gui/$(id -u)"
prod_vars="$config/prod.vars"
worker_env="$config/worker.env"

if [ "$(uname)" != Darwin ]; then
  echo "prod:install works on macOS only" >&2
  exit 1
fi
if ! mise=$(command -v mise) || [ "${mise#/}" = "$mise" ]; then
  echo "mise is not installed as a program with an absolute path; install it from https://mise.jdx.dev" >&2
  exit 1
fi
cd "$repo"
cli() { "$mise" exec node -- node "$here/cli.ts" "$@"; }

mkdir -p "$support/releases" "$support/state" "$support/backups" "$logs" "$config" "$agents"
chmod 700 "$config"

echo "secrets: $(cli prod-vars "$prod_vars" "$repo/apps/api/.dev.vars")"

# The worker's own installer stops after it creates worker.env, so the file comes first.
env_state=$(cli worker-env "$worker_env" "$prod_vars" http://localhost:8080)
if [ ! -f "$agents/io.airepetitor.worker.plist" ] || [ ! -x "$HOME/.local/bin/airepetitor-worker" ]; then
  bash "$repo/apps/worker/scripts/install-launchd.sh"
elif [ "$env_state" = changed ]; then
  launchctl kickstart -k "$domain/io.airepetitor.worker"
  echo "worker: restarted with the production settings"
else
  echo "worker: already set up"
fi

# install_agent <name> <script> [HH:MM or seconds between runs]: a service, a daily job (HH:MM) or a timed job (seconds).
install_agent() {
  local name=$1 script=$2 schedule=${3:-} label=io.airepetitor.prod.$1
  local state
  state=$(cli plist "$agents/$label.plist" "$label" "$logs/$name.log" "$mise" "$here/$script" "$schedule")
  if [ "$state" = changed ] || ! launchctl print "$domain/$label" >/dev/null 2>&1; then
    launchctl bootout "$domain/$label" 2>/dev/null || true
    launchctl bootstrap "$domain" "$agents/$label.plist"
    echo "$name: started ($label)"
  else
    echo "$name: already set up"
  fi
}
install_agent api run-api.sh
install_agent mdns run-mdns.sh
install_agent backup backup.sh 03:15

# The first deploy comes before the deploy agent, so the agent finds nothing new when it starts.
if ! MISE="$mise" bash "$here/deploy.sh"; then
  echo "The first deploy did not finish. Read the newest file in $logs/deploy, then run: mise run prod:deploy" >&2
fi
install_agent deploy deploy.sh 300

echo "copies: every day at 03:15 in $support/backups (the 14 newest stay). Restore with: mise run prod:restore"
echo "address: http://repetitor.local:8080"
echo "The deploy agent looks at main every 5 minutes. Check production with: mise run prod:status"
echo "Set automatic login and keep the Mac awake yourself (see the worker note above); this script uses no sudo."
