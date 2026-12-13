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
# Sign-in from the LAN name needs it as a trusted origin.
grep -v '^BETTER_AUTH_TRUSTED_ORIGINS=' "$vars" > "$vars.tmp" || true
echo "BETTER_AUTH_TRUSTED_ORIGINS=$origin" >> "$vars.tmp"
mv "$vars.tmp" "$vars"
chmod 600 "$vars"

dns-sd -P "AiRepetitor" _http._tcp local 5173 "$host" "$ip" >/dev/null &
announcer=$!
trap 'kill $announcer 2>/dev/null || true' EXIT

echo "open $origin on any device in this network (or http://$ip:5173)"
DEV_LAN=1 pnpm nx run-many -t dev --parallel=2
