#!/usr/bin/env bash
# `mise run dev` opened to the local Wi-Fi as http://<name>.local:5173 (macOS, Bonjour).
# The name is announced over mDNS while this runs; phones and laptops on the same network
# resolve it without any setup. Usage: mise run dev:lan [name], default «repetitor».
set -euo pipefail
name="${1:-repetitor}"
host="$name.local"
origin="http://$host:5173"
vars=apps/api/.dev.vars

iface=$(route -n get default 2>/dev/null | awk '/interface:/ {print $2}')
ip=$(ipconfig getifaddr "$iface" 2>/dev/null || true)
if [ -z "$ip" ]; then
  echo "no local network address; is Wi-Fi on?" >&2
  exit 1
fi

bash scripts/dev-setup.sh >/dev/null
# Upload links are built from BETTER_AUTH_URL, so a phone needs the Wi-Fi name there.
# Sign-in on the Mac still comes from localhost, which stays a trusted origin.
set_var() {
  grep -v "^$1=" "$vars" > "$vars.tmp" || true
  echo "$1=$2" >> "$vars.tmp"
  mv "$vars.tmp" "$vars"
  chmod 600 "$vars"
}
set_var BETTER_AUTH_URL "$origin"
set_var BETTER_AUTH_TRUSTED_ORIGINS "http://localhost:5173"

dns-sd -P "AiRepetitor" _http._tcp local 5173 "$host" "$ip" >/dev/null &
announcer=$!
# A later plain `mise run dev` must not give upload links to a name that is not announced.
cleanup() {
  kill "$announcer" 2>/dev/null || true
  set_var BETTER_AUTH_URL "http://localhost:5173"
}
trap cleanup EXIT

echo "open $origin on any device in this network (or http://$ip:5173)"
DEV_LAN=1 pnpm nx run-many -t dev --parallel=2
