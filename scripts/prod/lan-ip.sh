#!/usr/bin/env bash
# Prints the Mac's current local network address, or nothing when it has none (macOS).
set -euo pipefail
iface=$(route -n get default 2>/dev/null | awk '/interface:/ {print $2}' || true)
if [ -n "$iface" ]; then
  ipconfig getifaddr "$iface" 2>/dev/null || true
fi
