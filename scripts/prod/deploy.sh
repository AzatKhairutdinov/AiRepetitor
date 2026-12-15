#!/usr/bin/env bash
# Puts a commit into production. Run by the deploy agent every 5 minutes with no argument, and by the
# owner as `mise run prod:deploy [commit]`.
#   No argument: takes the newest commit on main, only when its `check` run on GitHub is green and it
#   was not deployed or failed before. Does nothing otherwise.
#   With a commit: deploys that commit, even when its check is not green or it failed before.
# Steps: build the release, copy the database, apply the migrations, switch `current`, restart the API,
# wait for /health. When the worker code changed (or its program is missing), the worker is built before
# anything changes, and installed and restarted after /health passes. If the health check fails, `current` goes back to the old release (code only; the
# migrations stay) and the commit is recorded as failed. Makes only outgoing calls. Never calls sudo.
set -euo pipefail

repo=$(cd "$(dirname "$0")/../.." && pwd)
here="$repo/scripts/prod"
support="$HOME/Library/Application Support/AiRepetitor"
logs="$HOME/Library/Logs/AiRepetitor/deploy"
mise="${MISE:-mise}"
mirror="$support/repo.git"
releases="$support/releases"
state="$support/state"
book="$support/deploy"
lock="$book/lock"
deployed_file="$book/deployed"
failed_file="$book/failed"
health_url=http://127.0.0.1:8080/health
worker_bin="$HOME/.local/bin/airepetitor-worker"
worker_target="$support/worker-target"
forced=${1:-}

export GIT_TERMINAL_PROMPT=0 CI=true

cli() { (cd "$repo" && "$mise" exec node -- node "$here/cli.ts" "$@"); }
mirror_git() { git --git-dir="$mirror" "$@"; }

case "$forced" in
-*)
  echo "usage: prod:deploy [commit]" >&2
  exit 2
  ;;
esac

mkdir -p "$releases" "$book" "$logs"

# One deploy at a time. A lock left by a process that is gone is taken over.
take_lock() {
  local pid
  if mkdir "$lock" 2>/dev/null; then
    echo $$ >"$lock/pid"
    return 0
  fi
  pid=$(cat "$lock/pid" 2>/dev/null || true)
  if [ -z "$pid" ]; then
    sleep 1 # the other deploy has made the lock and is writing its number
    pid=$(cat "$lock/pid" 2>/dev/null || true)
  fi
  if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
    return 1
  fi
  rm -rf "$lock"
  mkdir "$lock" 2>/dev/null && echo $$ >"$lock/pid"
}
if ! take_lock; then
  echo "another deploy is running; nothing to do"
  [ -z "$forced" ] || exit 1
  exit 0
fi
trap 'rm -rf "$lock"' EXIT

# --- Decide the commit --------------------------------------------------------
origin=$(git -C "$repo" remote get-url origin)
if [ -d "$mirror" ]; then
  mirror_git remote set-url origin "$origin"
else
  git clone --quiet --mirror "$origin" "$mirror" || {
    echo "cannot copy the repository from $origin; the deploy will try again at the next run" >&2
    exit 1
  }
fi
mirror_git fetch --quiet --prune origin || {
  echo "cannot fetch $origin; the deploy will try again at the next run" >&2
  exit 1
}

if [ -n "$forced" ]; then
  commit=$(mirror_git rev-parse --verify --quiet "${forced}^{commit}") || {
    echo "unknown commit: $forced" >&2
    exit 1
  }
  reason="the owner asked for $commit"
else
  head=$(mirror_git rev-parse --verify --quiet refs/heads/main) || {
    echo "the repository has no main branch" >&2
    exit 1
  }
  answer=$(cli decide "$origin" "$head" "$deployed_file" "$failed_file") || {
    echo "cannot tell if $head is green; the deploy will try again at the next run" >&2
    exit 1
  }
  if [ "${answer%% *}" != deploy ]; then
    echo "nothing to deploy: ${answer#* }"
    exit 0
  fi
  commit=$head
  reason=${answer#* }
fi

# --- One log for this deploy --------------------------------------------------
log="$logs/$(date -u +%Y%m%dT%H%M%SZ)-${commit:0:7}.log"
say() { printf '%s %s\n' "$(date -u +%H:%M:%S)" "$*" | tee -a "$log"; }
run() { "$@" >>"$log" 2>&1; }

old=""
if [ -L "$support/current" ]; then
  old=$(basename "$(readlink "$support/current")")
fi
switched=0
worker_note="not checked"
worker_built=0

say "deploy $commit: $reason"
say "now running: ${old:-nothing}"

# --- Steps --------------------------------------------------------------------
build_release() {
  local dir="$releases/$commit"
  if [ -f "$dir/.ready" ]; then
    say "release $commit exists already; using it"
    touch "$dir"
    return 0
  fi
  say "building release $commit"
  rm -rf "$dir"
  mkdir -p "$dir"
  run git --git-dir="$mirror" archive --format=tar -o "$dir.tar" "$commit" || return 1
  run tar -xf "$dir.tar" -C "$dir" || return 1
  rm -f "$dir.tar"
  run "$mise" trust --quiet "$dir" || return 1
  (cd "$dir" && run "$mise" exec node pnpm -- pnpm install --frozen-lockfile) || return 1
  (cd "$dir/apps/web" && run "$mise" exec node pnpm -- pnpm exec vite build) || return 1
  touch "$dir/.ready"
}

# Builds the worker before anything changes, so a failed build stops the deploy. The target folder is shared
# between releases, so the builds stay incremental. The program is installed later, after /health passes.
build_worker() {
  local old_tree="" new_tree installed=no answer dir="$releases/$commit"
  new_tree=$(mirror_git rev-parse --verify --quiet "$commit:apps/worker" || true)
  if [ -n "$old" ]; then
    old_tree=$(mirror_git rev-parse --verify --quiet "$old:apps/worker" || true)
  fi
  [ ! -x "$worker_bin" ] || installed=yes
  answer=$(cli worker-build "$old_tree" "$new_tree" "$installed") || return 1
  if [ "${answer%% *}" != build ]; then
    worker_note="not rebuilt (${answer#* })"
    say "worker: $worker_note"
    return 0
  fi
  say "worker: building (${answer#* })"
  (cd "$dir" && run "$mise" install rust) || return 1
  (cd "$dir" && run bash apps/worker/scripts/install-pdfium.sh) || return 1
  (cd "$dir" && run "$mise" exec rust -- cargo build --release \
    --manifest-path apps/worker/Cargo.toml --target-dir "$worker_target") || return 1
  worker_built=1
  worker_note="built, not installed yet"
}

# The program is copied beside the old one and moved over it, so it is never half written.
install_worker() {
  mkdir -p "$(dirname "$worker_bin")"
  run install -m 755 "$worker_target/release/airepetitor-worker" "$worker_bin.new" &&
    mv -f "$worker_bin.new" "$worker_bin" &&
    run launchctl kickstart -k "gui/$(id -u)/io.airepetitor.worker"
}

copy_database() {
  local dir file
  dir="$support/deploy-copies/$(date -u +%Y%m%dT%H%M%SZ)-${commit:0:7}"
  while IFS= read -r -d '' file; do
    mkdir -p "$dir"
    sqlite3 "$file" ".backup \"$dir/$(basename "$file")\"" >>"$log" 2>&1 || return 1
  done < <(find "$state/v3/d1" -name '*.sqlite' -print0 2>/dev/null)
  if [ -d "$dir" ]; then
    say "database copied to $dir"
  else
    say "no database yet; nothing to copy"
  fi
}

migrate() {
  say "applying the database migrations"
  (cd "$releases/$commit/apps/api" && run "$mise" exec node pnpm -- pnpm exec wrangler d1 migrations apply DB \
    --local --persist-to "$state" --config wrangler.prod.toml)
}

# The new link is made beside `current` and moved over it, so `current` is never missing.
switch_to() {
  ln -sfn "$releases/$1" "$support/current.tmp" && mv -fh "$support/current.tmp" "$support/current"
}

restart_api() {
  run launchctl kickstart -k "gui/$(id -u)/io.airepetitor.prod.api"
}

wait_healthy() {
  local _
  for _ in $(seq 1 30); do
    if curl -fsS --max-time 3 "$health_url" >/dev/null 2>&1; then
      return 0
    fi
    sleep 2
  done
  return 1
}

deploy_commit() {
  build_release || {
    say "the build of the release failed (see above in this log)"
    return 1
  }
  build_worker || {
    say "worker: the build failed (see above in this log); nothing is changed"
    worker_note="build failed, the old program stays"
    return 1
  }
  copy_database || {
    say "cannot copy the database; nothing is changed"
    return 1
  }
  migrate || {
    say "the database migrations failed; the old release keeps running"
    return 1
  }
  say "switching to $commit"
  switch_to "$commit" || {
    say "cannot switch to the new release"
    return 1
  }
  switched=1
  restart_api || {
    say "cannot restart the API service (is it installed? run: mise run prod:install)"
    return 1
  }
  say "waiting for $health_url"
  wait_healthy || {
    say "the health check did not pass in about a minute"
    return 1
  }
  say "the health check passed"
  if [ "$worker_built" = 1 ]; then
    install_worker || {
      say "cannot install the new worker program or restart the worker service (is it installed? run: mise run prod:install)"
      worker_note="built, but installing or restarting it failed"
      return 1
    }
    worker_note="rebuilt, installed and restarted"
  fi
}

roll_back() {
  if [ -n "$old" ]; then
    say "rolling back to $old"
    if switch_to "$old" && restart_api && wait_healthy; then
      summary="rolled back to $old, which answers the health check"
    else
      summary="rolled back to $old, but it does not answer the health check; look at: mise run prod:status"
    fi
  else
    rm -f "$support/current"
    restart_api || true
    summary="there is no earlier release; production waits for the next deploy"
  fi
}

# Keeps the newest releases, the current one and the previous one.
prune_releases() {
  local names=() name previous=""
  while IFS= read -r name; do
    names+=("$name")
  done < <(ls -t "$releases")
  if [ -L "$support/previous" ]; then
    previous=$(basename "$(readlink "$support/previous")")
  fi
  while IFS= read -r name; do
    rm -rf "${releases:?}/$name"
    say "removed old release $name"
  done < <(cli prune "$commit" "$previous" "${names[@]}")
}

# --- Run ----------------------------------------------------------------------
if deploy_commit; then
  if [ -n "$old" ] && [ "$old" != "$commit" ]; then
    ln -sfn "$releases/$old" "$support/previous"
  fi
  echo "$commit $(date -u +%FT%TZ)" >>"$deployed_file"
  prune_releases
  say "worker: $worker_note"
  say "ok: deployed $commit (before: ${old:-nothing})"
else
  summary="the old release was not changed"
  if [ "$switched" = 1 ]; then
    roll_back
  fi
  echo "$commit $(date -u +%FT%TZ)" >>"$failed_file"
  say "worker: $worker_note"
  say "failed: $commit; $summary. It is not tried again; force it with: mise run prod:deploy $commit"
  exit 1
fi
