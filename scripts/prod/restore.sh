#!/usr/bin/env bash
# Puts a daily copy of the production data back: scripts/prod/restore.sh [folder]
# Without a folder it lists the copies. With one it asks for `yes`, stops the API, keeps the data it
# replaces as `state.before-restore-<time>`, copies the chosen databases and files in, starts the API and
# checks /health. If the check fails, the kept data goes back. Workflow state stays as it is.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
support="$HOME/Library/Application Support/AiRepetitor"
state="$support/state"
backups="$support/backups"
agents="$HOME/Library/LaunchAgents"
label=io.airepetitor.prod.api
domain="gui/$(id -u)"
mise="${MISE:-mise}"
# Paths inside `state` that hold production data. backup.sh copies the same paths.
data_dirs=(v3/d1 v3/r2)

# mise reads the tool versions of the repository, and launchd starts a script in /.
cli() ( cd "$here" && "$mise" exec node -- node cli.ts "$@" )
# A clone on APFS costs no space and no time; any other disk gets a plain copy.
copy_tree() { cp -cR "$1" "$2" 2>/dev/null || cp -R "$1" "$2"; }
healthy() { curl -fsS --max-time 3 http://127.0.0.1:8080/health >/dev/null 2>&1; }

stop_api() {
  launchctl bootout "$domain/$label" 2>/dev/null || true
  for _ in $(seq 1 30); do
    healthy || break
    sleep 1
  done
  sleep 2 # let the database files close
}

start_api() {
  launchctl bootstrap "$domain" "$agents/$label.plist"
}

# Puts the kept data back in place of whatever is in `state` now. The API must be stopped.
put_back() {
  rm -rf "$state"
  mv "$kept" "$state"
}

# If the script stops for any other reason after the data moved, the kept data goes back too.
finished=1
trap '
  if [ "$finished" = 0 ]; then
    echo "restore: stopped half way; putting the kept data back" >&2
    stop_api
    put_back
    start_api
    echo "restore: the kept data is back. Nothing was restored." >&2
  fi
' EXIT

wait_healthy() {
  for _ in $(seq 1 90); do
    healthy && return 0
    sleep 1
  done
  return 1
}

if [ "$#" -eq 0 ]; then
  names=$(cli backups-list "$backups")
  if [ -z "$names" ]; then
    echo "No copies yet in $backups. Make one with: bash scripts/prod/backup.sh"
    exit 0
  fi
  echo "Copies, newest first:"
  while IFS= read -r name; do
    printf '  %s  %s\n' "$name" "$(du -sh "$backups/$name" | cut -f1)"
  done <<<"$names"
  echo "Restore one with: mise run prod:restore <folder>"
  exit 0
fi

# A name that is not in the copies stops here, before anything changes.
folder=$(cli backups-choose "$backups" "$1") || {
  echo "Nothing changed. List the copies with: mise run prod:restore" >&2
  exit 1
}
if [ ! -f "$agents/$label.plist" ]; then
  echo "The API is not installed. Run: mise run prod:install" >&2
  exit 1
fi

echo "This replaces the production data with the copy $folder."
echo "The data now in place is kept as state.before-restore-<time>."
printf 'Type yes to go on: '
read -r answer || answer=""
if [ "$answer" != yes ]; then
  echo "Nothing changed."
  exit 1
fi

kept="$support/state.before-restore-$(date +%Y%m%d-%H%M%S)"
echo "restore: stopping the API"
stop_api

[ -d "$state" ] || mkdir -p "$state"
mv "$state" "$kept"
finished=0
echo "restore: kept the data now in place as $(basename "$kept")"

# Workflow state and anything else outside the data paths comes over from the kept state as it is.
mkdir -p "$state"
copy_tree "$kept/." "$state/"
for dir in "${data_dirs[@]}"; do
  rm -rf "${state:?}/$dir"
  if [ -d "$backups/$folder/$dir" ]; then
    mkdir -p "$(dirname "$state/$dir")"
    copy_tree "$backups/$folder/$dir" "$state/$dir"
  fi
done
echo "restore: copied $folder into the data folder"

echo "restore: starting the API and checking /health"
start_api
if wait_healthy; then
  finished=1
  echo "restore: done. The API answers with the data of $folder."
  echo "The replaced data stays in $(basename "$kept"); remove it yourself when you no longer need it."
  exit 0
fi

echo "restore: the API did not answer /health; putting the kept data back" >&2
stop_api
put_back
finished=1
start_api
if wait_healthy; then
  echo "restore: the kept data is back and the API answers. Nothing was restored." >&2
else
  echo "restore: the kept data is back, but the API does not answer. Check: mise run prod:status" >&2
fi
exit 1
