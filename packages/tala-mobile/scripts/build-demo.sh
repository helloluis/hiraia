#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
: "${HIRAIA_CHECKIN_OUTPUT:?Set an external per-build evidence directory}"
python3 ../../deploy/checkin_gate.py verify --output "$HIRAIA_CHECKIN_OUTPUT/tala-android-preflight.json"
source "$HOME/.config/hiraia/build-env.sh"
export TALA_ANDROID_APPLICATION_ID=com.hiraia.tala.next
export EXPO_PUBLIC_TALA_API_URL=https://tala.hiraia.org
export TALA_BUILD_DATE="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
export CI=1
# Public reader runtime only; no teaching packs/PDF/PPTX in the APK.
node ../tala-desktop/scripts/build-offline.cjs android
pnpm export
export TALA_BUNDLE_BYTES="$(node -e 'const fs=require("fs");const p="dist/_expo/static/js/android";console.log(fs.statSync(p+"/"+fs.readdirSync(p).find(f=>f.endsWith(".hbc"))).size)')"
pnpm exec expo prebuild --platform android --no-install
# A single-use daemon avoids stopping other workers' Gradle daemons.
(cd android && ./gradlew :app:assembleRelease --no-daemon --max-workers 2 \
  -PreactNativeArchitectures=arm64-v8a,armeabi-v7a -Pexpo.useLegacyPackaging=true --console plain)
bash scripts/sign-demo.sh
node scripts/demo-manifest.cjs
python3 ../../deploy/checkin_gate.py finish \
  --preflight "$HIRAIA_CHECKIN_OUTPUT/tala-android-preflight.json" \
  --output "$HIRAIA_CHECKIN_OUTPUT/tala-android-build.json" \
  --operation tala-android-demo-build \
  --artifact /tmp/tala-apk/tala.apk --artifact /tmp/tala-apk/tala-apk.json \
  --verification 'Same reviewed full source, stable demo signing script and local APK/descriptor hashes. Native offline tests and publication are separate.'
