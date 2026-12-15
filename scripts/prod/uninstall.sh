#!/usr/bin/env bash
# Stops the production services and removes their LaunchAgents.
# Releases, state, copies, logs, secrets and the worker program stay where they are.
set -euo pipefail

agents="$HOME/Library/LaunchAgents"
domain="gui/$(id -u)"

for label in io.airepetitor.prod.api io.airepetitor.prod.mdns io.airepetitor.prod.deploy \
  io.airepetitor.prod.backup io.airepetitor.worker; do
  launchctl bootout "$domain/$label" 2>/dev/null || true
  rm -f "$agents/$label.plist"
  echo "removed $label"
done
echo "kept: releases, data, copies, logs and secrets. Install again with: mise run prod:install"
