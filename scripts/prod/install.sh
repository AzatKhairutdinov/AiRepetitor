#!/usr/bin/env bash
# Installs production on this Mac: folders, secrets, the extraction worker and three LaunchAgents
# (the API on :8080, the name repetitor.local and the daily copy of the data).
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

# install_agent <name> <script> [HH:MM]: with a time the agent runs once a day, without one it keeps running.
install_agent() {
  local name=$1 script=$2 daily=${3:-} label=io.airepetitor.prod.$1
  local state
  state=$(cli plist "$agents/$label.plist" "$label" "$logs/$name.log" "$mise" "$here/$script" "$daily")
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

echo "copies: every day at 03:15 in $support/backups (the 14 newest stay). Restore with: mise run prod:restore"
echo "address: http://repetitor.local:8080"
echo "The API waits for the first release. Check it with: mise run prod:status"
echo "Set automatic login and keep the Mac awake yourself (see the worker note above); this script uses no sudo."
