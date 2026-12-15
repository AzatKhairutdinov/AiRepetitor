#!/usr/bin/env bash
# Shows what runs in production: services, version, health, last deploy, newest copy, address.
set -uo pipefail

here=$(cd "$(dirname "$0")" && pwd)
support="$HOME/Library/Application Support/AiRepetitor"
logs="$HOME/Library/Logs/AiRepetitor"
agents="$HOME/Library/LaunchAgents"
domain="gui/$(id -u)"

for label in io.airepetitor.prod.api io.airepetitor.prod.mdns io.airepetitor.worker \
  io.airepetitor.prod.deploy io.airepetitor.prod.backup; do
  info=$(launchctl print "$domain/$label" 2>/dev/null) || info=""
  if [ -n "$info" ]; then
    if echo "$info" | grep -q 'state = running'; then state=running; else state="not running"; fi
  elif [ -f "$agents/$label.plist" ]; then
    state="not loaded"
  elif [[ $label == io.airepetitor.prod.deploy || $label == io.airepetitor.prod.backup ]]; then
    continue # installed by a later step; do not report what does not exist yet
  else
    state="not installed"
  fi
  printf '%-28s %s\n' "$label" "$state"
done

if [ -L "$support/current" ]; then
  version=$(basename "$(readlink "$support/current")")
else
  version="none yet (waiting for the first deploy)"
fi
echo "current version:  $version"

if curl -fsS --max-time 3 http://127.0.0.1:8080/health >/dev/null 2>&1; then
  echo "health:           ok"
else
  echo "health:           no answer on http://127.0.0.1:8080/health"
fi

last_log=$(find "$logs/deploy" -type f 2>/dev/null | sort | tail -n 1)
if [ -n "$last_log" ]; then
  echo "last deploy:      $(tail -n 1 "$last_log") ($(basename "$last_log"))"
else
  echo "last deploy:      none"
fi

newest_copy=$(find "$support/backups" -mindepth 1 -maxdepth 1 -type d 2>/dev/null | sort | tail -n 1)
echo "newest copy:      $(basename "${newest_copy:-none}")"

ip=$(bash "$here/lan-ip.sh")
echo "address:          http://repetitor.local:8080${ip:+ (or http://$ip:8080)}"
