#!/usr/bin/env bash
# The projection contract (PROJECTION-CONTRACT.md), runnable from any FULL clone (for example on b11-002), never on
# the production host: export the supported host set of <commit> straight from Git's objects into a NEW folder,
# byte-verify it against the commit, run exactly the deploy's frozen install and web build there with the pinned Node
# and pnpm, then check that the projection is still byte-identical and nothing was written outside node_modules and
# the web build.
#   packages/tala-server/deploy/checkin/projection-check.sh <commit> <new output folder outside the clone>
# Node and pnpm must be first on PATH at exactly the pinned versions. Exit 0 only when every step passed; the output
# folder keeps summary.txt, source-manifest.json, install.log, build.log and the projection itself.
set -uo pipefail
COMMIT="${1:?usage: projection-check.sh <commit> <new output folder>}"
OUT="${2:?usage: projection-check.sh <commit> <new output folder>}"
NODE_VERSION=v22.23.4
PNPM_VERSION=9.15.9
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
HOOK=(python3 -I -B "$HERE/tala_checkin.py")
mkdir "$OUT" || exit 2
log() { printf '%s\n' "$*" | tee -a "$OUT/summary.txt"; }
fail() { log "FAILED: $*"; exit 1; }
node_version="$(node --version 2>&1)"; pnpm_version="$(pnpm --version 2>&1)"
[ "$node_version" = "$NODE_VERSION" ] || fail "node is $node_version, not $NODE_VERSION"
[ "$pnpm_version" = "$PNPM_VERSION" ] || fail "pnpm is $pnpm_version, not $PNPM_VERSION"
log "projection contract · commit $COMMIT · node $node_version · pnpm $pnpm_version · started $(date -u +%FT%TZ)"

t=$SECONDS
line="$("${HOOK[@]}" export-projection --commit "$COMMIT" --dest "$OUT/projection" --record "$OUT/source-manifest.json")" ||
  fail "1. export + byte check of the projection"
read -r FULL TREE FILES BYTES <<< "$line"
log "1. export + byte check: exit 0 in $((SECONDS - t)) s · commit $FULL · projection tree $TREE · $FILES files · $BYTES bytes"

cd "$OUT/projection" || fail "no projection"
t=$SECONDS
CI=true pnpm install --frozen-lockfile --filter "@hiraia/tala-web..." > "$OUT/install.log" 2>&1; rc=$?
log "2. CI=true pnpm install --frozen-lockfile --filter \"@hiraia/tala-web...\": exit $rc in $((SECONDS - t)) s"
[ "$rc" = 0 ] || { tail -n 20 "$OUT/install.log" | tee -a "$OUT/summary.txt"; fail "2. frozen install"; }

t=$SECONDS
( cd packages/tala-web && NODE_ENV=production pnpm build ) > "$OUT/build.log" 2>&1; rc=$?
log "3. cd packages/tala-web && NODE_ENV=production pnpm build: exit $rc in $((SECONDS - t)) s"
[ "$rc" = 0 ] || { tail -n 30 "$OUT/build.log" | tee -a "$OUT/summary.txt"; fail "3. web build"; }

checks="$("${HOOK[@]}" check-projection --dest "$OUT/projection" --record "$OUT/source-manifest.json" 2>&1)" ||
  { log "$checks"; fail "4. after the build: projection, nothing outside node_modules and the web build, records"; }
log "4. $checks" "PASSED $(date -u +%FT%TZ)"
