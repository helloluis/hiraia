#!/usr/bin/env bash
# Deploy one tagged commit of tala-v1 on the apps host THROUGH THE CHECK-IN GATE. Run as root ON THE HOST, from the
# FULL clean release checkout, already checked out (detached) at the tag; never from a copy of this script:
#   HIRAIA_RELEASE_REF=refs/tags/<tag> HIRAIA_CHECKIN_REVIEW=<owner review .json> <checkout>/packages/tala-server/deploy/deploy.sh <tag>
# Roll back to a retained release that a deploy receipt validated (no build, no new source):
#   HIRAIA_RELEASE_REF=<the checkout's exact ref> HIRAIA_CHECKIN_REVIEW=<its review> \
#     <checkout>/packages/tala-server/deploy/deploy.sh --rollback <tag> --recovery-receipt <that deploy's receipt.json>
# Layout: <checkout> (full clone, the gate's authority) · /opt/tala/releases/<tag> (an exact projection of the
#         supported host set of that commit, never a checkout) · /opt/tala/current -> release ·
#         /var/lib/tala-release/receipts (evidence, outside every checkout) · /etc/tala/tala.env (secrets, 600) ·
#         /var/lib/tala (SQLite + download dir) · systemd unit `tala`
# Nothing is staged, switched or restarted until the gate (checkin/tala_checkin.py over deploy/checkin_gate.py) has
# passed. Projects the verified commit beside the running release (checkin/PROJECTION-CONTRACT.md), installs frozen
# and builds there, checks the projection again, switches the symlink, restarts, waits for the exact health label
# and writes a receipt; if the new release does not come up, puts back exactly the release that was live.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
CHECKOUT="$(git -C "$HERE" rev-parse --show-toplevel 2>/dev/null)" ||
  { echo "!! run deploy.sh from the full release checkout, not a copy (README: Check-in gate)" >&2; exit 2; }
GATE=(python3 -I -B "$HERE/checkin/tala_checkin.py")
ROOT="$(readlink -f "${TALA_ROOT:-/opt/tala}")"
EVIDENCE="${TALA_RELEASE_EVIDENCE:-/var/lib/tala-release/receipts}"
TRIES="${TALA_HEALTH_TRIES:-30}"
STAMP="$(date -u +%Y%m%dT%H%M%S.%NZ)"
PREV=""; if [ -d "$ROOT/current" ]; then PREV="$(readlink -f "$ROOT/current")"; fi

usage() { echo "usage: deploy.sh <tag> | deploy.sh --rollback <tag> --recovery-receipt <receipt.json>" >&2; exit 2; }
switch_to() { # <release dir> <build id>
  ln -sfn "$1" "$ROOT/current.new" && mv -Tf "$ROOT/current.new" "$ROOT/current"
  printf 'TALA_BUILD_ID=%s\n' "$2" > "$ROOT/build.env"
  systemctl restart tala
}
healthy() { # <file for the response> <new|previous>: JSON, ok true and that release's exact version label
  for _ in $(seq 1 "$TRIES"); do
    if curl -fsS -m 3 -o "$1" http://127.0.0.1:3220/api/v1/health 2>/dev/null &&
      "${GATE[@]}" health --run "$RUN" --file "$1" --which "$2"; then return 0; fi
    sleep 1
  done
  return 1
}
put_back() { # <abandoned release>: only the release that was live at preflight, checked against its record
  journalctl -u tala -n 30 --no-pager >&2 || true
  if [ -n "$PREV" ] && [ -d "$PREV" ] && [ "$PREV" != "$1" ] && "${GATE[@]}" restore-check --run "$RUN" --release "$PREV"; then
    switch_to "$PREV" "$(basename "$PREV")"
    if healthy "$RUN/restore-health.json" previous; then ok=1; else ok=0; fi
    "${GATE[@]}" restore-receipt --run "$RUN" --release "$PREV" --healthy "$ok" || true
    echo "!! put back $PREV (healthy=$ok); record $RUN/recovery.json" >&2
  fi
  exit 1
}

if [ "${1:-}" = --rollback ]; then
  [ $# -eq 4 ] && [ "$3" = --recovery-receipt ] || usage
  TAG="$2"; REL="$ROOT/releases/$TAG"; RUN="$EVIDENCE/$TAG/$STAMP-rollback"
  # The gate first: the tooling checkout passes it, and the target is exactly the retained set its receipt validated.
  "${GATE[@]}" rollback-check --tag "$TAG" --release "$REL" --recovery-receipt "$4" --run "$RUN" --previous "$PREV"
  switch_to "$REL" "$TAG"
  if healthy "$RUN/health.json" new && "${GATE[@]}" rollback-receipt --run "$RUN"; then
    echo "==> rolled back to $TAG; receipt $RUN/receipt.json"; exit 0
  fi
  echo "!! rollback to $TAG did not become healthy or its receipt failed" >&2
  put_back "$REL"
fi

[ $# -eq 1 ] || usage
TAG="$1"; REL="$ROOT/releases/$TAG"; RUN="$EVIDENCE/$TAG/$STAMP"
# 1. The gate, before anything is staged: this checkout is full, clean, reviewed and exactly the remote tag.
COMMIT="$("${GATE[@]}" preflight --tag "$TAG" --release "$REL" --run "$RUN" --previous "$PREV")"
# 2. Stage beside the running release: a fresh gate check of the checkout, then the supported host set of that commit,
#    written from Git's objects into a new directory and byte-verified (the full checkout cannot install frozen).
"${GATE[@]}" project --run "$RUN" --release "$REL"
cd "$REL"
echo "==> $TAG at $COMMIT (projection of the supported host set)"
CI=true pnpm install --frozen-lockfile --filter "@hiraia/tala-web..."
( cd packages/tala-web && NODE_ENV=production pnpm build )
mkdir -p packages/tala-web/.next/cache && chown -R tala:tala packages/tala-web/.next/cache
chmod -R o+rX "$REL" 2>/dev/null || true
# 3. Before the switch: a fresh gate check of the checkout, the projection still exactly the commit, then the records
#    of the web build and the lock integrity. Any failure stops here: nothing is switched or restarted.
"${GATE[@]}" verify-release --run "$RUN"
# 4. Switch, restart, check, receipt.
switch_to "$REL" "$TAG"
if healthy "$RUN/health.json" new && "${GATE[@]}" finish --run "$RUN"; then
  echo "==> healthy on $TAG; receipt $RUN/receipt.json"; exit 0
fi
echo "!! $TAG did not become healthy or its receipt failed" >&2
put_back "$REL"
