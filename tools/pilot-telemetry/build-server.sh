#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
source "$ROOT/deploy/checkin-shell.sh"
checkin_begin "$ROOT"
cd "$ROOT"
node_modules/.bin/esbuild packages/web/scripts/telemetry-server.ts \
  --bundle --platform=node --target=node22 --format=cjs --packages=external \
  --outfile=packages/web/.telemetry/server.cjs
checkin_finish telemetry-build 'Compiler completed; local bundle hash only. Host installation and served-byte verification remain separately authorized.' \
  "$ROOT/packages/web/.telemetry/server.cjs"
