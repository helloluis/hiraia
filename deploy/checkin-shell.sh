#!/usr/bin/env bash
# Source from a deployment entrypoint. This verifies preservation, not permission.
checkin_begin() {
  CHECKIN_ROOT="$1"
  : "${HIRAIA_CHECKIN_OUTPUT:?Set a new external check-in receipt filename}"
  if [ -z "${HIRAIA_BUILD_ID:-${GITHUB_RUN_ID:-}}" ]; then
    echo 'Set HIRAIA_BUILD_ID for this operation (CI supplies GITHUB_RUN_ID).' >&2
    return 1
  fi
  if [ -e "$HIRAIA_CHECKIN_OUTPUT" ] || [ -e "$HIRAIA_CHECKIN_OUTPUT.before.json" ]; then
    echo 'Check-in receipt exists; inspect the prior attempt before retrying.' >&2
    return 1
  fi
  python3 "$CHECKIN_ROOT/deploy/checkin_gate.py" --root "$CHECKIN_ROOT" verify \
    --output "$HIRAIA_CHECKIN_OUTPUT.before.json"
}

checkin_finish() {
  local operation="$1" verification="$2"
  shift 2
  local args=()
  for file in "$@"; do args+=(--artifact "$file"); done
  python3 "$CHECKIN_ROOT/deploy/checkin_gate.py" --root "$CHECKIN_ROOT" finish \
    --preflight "$HIRAIA_CHECKIN_OUTPUT.before.json" --output "$HIRAIA_CHECKIN_OUTPUT" \
    --operation "$operation" --verification "$verification" "${args[@]}"
}
