#!/usr/bin/env bash
# Copies the production data into a dated folder: the databases (D1) and the uploaded files (R2).
# The copy keeps the same paths as `state`, so a restore is a plain copy back. Workflow state is not copied.
# Keeps the 14 newest folders and logs the size of each. Started once a day by launchd; safe to run again.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
support="$HOME/Library/Application Support/AiRepetitor"
state="$support/state"
backups="$support/backups"
mise="${MISE:-mise}"
# Paths inside `state` that hold production data. restore.sh copies the same paths back.
data_dirs=(v3/d1 v3/r2)

# mise reads the tool versions of the repository, and launchd starts a script in /.
cli() ( cd "$here" && "$mise" exec node -- node cli.ts "$@" )
# A clone on APFS costs no space and no time; any other disk gets a plain copy.
copy() { cp -c "$1" "$2" 2>/dev/null || cp "$1" "$2"; }

day=$(date +%Y-%m-%d)
work="$backups/.tmp-$day"

mkdir -p "$backups"
rm -rf "$backups"/.tmp-*

found=0
for dir in "${data_dirs[@]}"; do
  if [ -d "$state/$dir" ]; then found=1; fi
done
if [ "$found" = 0 ]; then
  echo "backup: no production data in $state yet; nothing to copy"
  exit 0
fi

# A database is copied first with sqlite3, which gives a whole file even while the API writes.
# Uploaded files come after it, so every file a database names is in the copy.
for dir in "${data_dirs[@]}"; do
  [ -d "$state/$dir" ] || continue
  while IFS= read -r -d '' file; do
    rel=${file#"$state"/}
    mkdir -p "$(dirname "$work/$rel")"
    sqlite3 "$file" ".backup '$work/$rel'"
  done < <(find "$state/$dir" -type f -name '*.sqlite' -print0)
done
for dir in "${data_dirs[@]}"; do
  [ -d "$state/$dir" ] || continue
  while IFS= read -r -d '' file; do
    rel=${file#"$state"/}
    mkdir -p "$(dirname "$work/$rel")"
    copy "$file" "$work/$rel"
  done < <(find "$state/$dir" -type f ! -name '*.sqlite' ! -name '*.sqlite-wal' ! -name '*.sqlite-shm' -print0)
done

# The new folder replaces one of the same day only when it is whole.
rm -rf "${backups:?}/$day"
mv "$work" "$backups/$day"
echo "backup: $day ($(du -sh "$backups/$day" | cut -f1))"

while IFS= read -r old; do
  [ -n "$old" ] || continue
  rm -rf "${backups:?}/$old"
  echo "backup: removed $old"
done < <(cli backups-remove "$backups")

while IFS= read -r name; do
  [ -n "$name" ] || continue
  echo "backup: kept $name ($(du -sh "$backups/$name" | cut -f1))"
done < <(cli backups-list "$backups")
