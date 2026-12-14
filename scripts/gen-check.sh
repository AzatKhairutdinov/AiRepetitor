#!/usr/bin/env bash
# Generated-code gate: regenerate, then fail if the output changed.
# Compares before/after content, so it works for committed and uncommitted files.
set -euo pipefail
hash_tree() { find libs/contract/src libs/contract/openapi apps/api/src/playbook.generated.ts apps/web/src/components/CATALOG.md -type f -print0 2>/dev/null | sort -z | xargs -0 shasum | shasum; }
before=$(hash_tree)
pnpm nx run contract:generate >/dev/null
node scripts/gen-playbook.ts
pnpm exec oxfmt apps/api/src/playbook.generated.ts >/dev/null
node scripts/gen-web-catalog.ts
after=$(hash_tree)
if [ "$before" != "$after" ]; then
  echo "libs/contract, the embedded Playbook or the web parts catalog was out of date and has been regenerated. Review and commit it." >&2
  exit 1
fi
