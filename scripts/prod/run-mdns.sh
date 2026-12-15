#!/usr/bin/env bash
# The name repetitor.local on the local network (started by launchd, restarted when it stops).
# Announces the name with the Mac's current IP, and again when the IP changes.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
config="$HOME/.config/airepetitor"
announced=""
pid=""
trap '[ -z "$pid" ] || kill "$pid" 2>/dev/null || true' EXIT

while true; do
  ip=$(bash "$here/lan-ip.sh")
  if [ -n "$ip" ] && [ "$ip" != "$announced" ]; then
    [ -z "$pid" ] || kill "$pid" 2>/dev/null || true
    dns-sd -P "AiRepetitor" _http._tcp local 8080 repetitor.local "$ip" >/dev/null &
    pid=$!
    announced=$ip
    echo "announcing repetitor.local as $ip"
    # Sign-in trusts the IP the API started with, so the API starts again when it differs.
    if [ -f "$config/api.ip" ] && [ "$(cat "$config/api.ip")" != "$ip" ]; then
      launchctl kickstart -k "gui/$(id -u)/io.airepetitor.prod.api" || true
    fi
  fi
  sleep 10
done
