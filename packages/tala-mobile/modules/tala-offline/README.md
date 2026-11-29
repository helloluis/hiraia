# Tala V1 offline curriculum module (candidate)

This is an Expo local module discovered under `packages/tala-mobile/modules`.
It adds no npm dependency and does not change the root lockfile. It does not
belong to the older `packages/tala` or Hiraia student apps.

The bundled assets are the small public reader runtime and existing Tala fonts.
Published curriculum, guides, PDFs and PPTX files are never bundled here.
`packages/tala-desktop/scripts/build-offline.cjs android` builds this runtime
from the same full source as the app, using existing locked web build tools.

## Boundaries

- `OfflineActivity` loads only allowlisted bundled files at
  `https://offline.tala.invalid/`. It cannot navigate remotely, open windows,
  load arbitrary file/content URLs, bypass TLS errors or grant permissions.
  The WebView's network loads are disabled; CSP disallows fetch/frames/objects.
- `OfflineSession` verifies a retained native token against auth/me. A network
  failure can restore only the same encrypted token binding/account. A changed,
  expired or rejected identity cannot select another account's files. Locking
  invalidates the generation before returning and closes the old reader.
- `OfflineBridge` permits scoped encrypted KV operations, exact catalogue/pack
  GET routes, bounded SHA-256 streams and explicit PDF/PPTX copies. There is no
  arbitrary URL, path, shell, sync write, upload or token access in JavaScript.
  Three workers, 16 queued calls, four network streams and one export bound the
  native work. Renderer downloads use two tasks and 64 KiB chunks. SHA/export
  never require retaining an entire PDF in JavaScript memory.
- `EncryptedFiles` stores AES-GCM records in no-backup private app storage, with
  an Android Keystore key per scope, authenticated record names, fsync and atomic
  replacement. Explicit removal is local only. No expiry or eviction policy is
  implemented. Temporary export bytes are private, size/hash checked, and removed
  after save/cancel/reader destruction; stale temp files are removed on next open.
- The teacher chooses a separate file through ACTION_CREATE_DOCUMENT. Files are
  never executed or opened automatically. Deliberately exported documents belong
  to the chosen destination; the app never replaces them during source updates.

The WebView has no bearer/session token. Its short-lived reader encryption key
protects the shared storage representation; the outer Keystore protection never
leaves native code. Logging, receipts and test output must not contain either.

## Verification status and execution route

`scripts/check-offline-android.py` compiles six runtime Kotlin sources plus the
instrumentation source against an existing Android SDK, Expo and React classes.
It runs 51 JVM controls for URL/key/origin/account boundaries and writes source
hashes outside the checkout. This proves compilation and pure policy behavior,
**not** Android Keystore/WebView behavior or app parity.

The emulator-only `OfflineInstrumentation` source uses a disposable library-test
APK (`org.hiraia.tala.offline.test`). It refuses a physical device or teacher app,
uses a process-local deny-all HTTPS transport, and tests real Keystore writes,
fresh-store reopen, corruption/replacement/account rejection, actual WebView
settings/CSP and rejected bridge capabilities. No production credential, DB,
socket, account registration or delete is used. Its source has compiled; it has
not yet executed. This boundary test is separate from whole-app offline material
testing with the synthetic and private published fixtures.

The release owner reviews source/security tests before any candidate APK build.
On b11-dev use the existing authorized SDK and stable Tala-next demo key. The
candidate keeps `com.hiraia.tala.next` and advances only the standard demo to
1.0.0-demo.2 / versionCode 2. The experimental QVAC app is outside this change.
Do not substitute a debug/replacement key for a published candidate.

After source review, the required native walk is: save each material, stop the
app, disable networking before relaunch, reopen/present/export, pause/cancel/
resume, inject bounded storage failures, switch accounts, update and remove
locally; reconcile files/bytes and measure memory. Native results are pending.
Browser execution of the shared reader is not an Android result.

### Separate-process reader walk (test source; execution pending)

After native source/security review, prepare test-only bytes with the existing
locked `tsx`:

```
node_modules/.bin/tsx packages/tala-mobile/scripts/prepare-offline-instrumentation.mts
```

The generator can read only the authored synthetic fixture in this repository;
it refuses pack environment overrides. It uses the real server inventory builder,
checks every asset and writes under `android/src/androidTest/assets/` only. These
files never enter a release APK. Build the library's disposable test APK with the
owner's toolchain and install it only on a dedicated emulator. Do not run the
instrumentation against `com.hiraia.tala.next` or a physical teacher device.

On that emulator, first run the existing boundary instrumentation (no arguments).
Then use a fresh disposable test install for the material walk:

```
adb -s <emulator-serial> shell am instrument -w -e walkPhase save org.hiraia.tala.offline.test/org.hiraia.tala.offline.OfflineInstrumentation
adb -s <emulator-serial> shell am force-stop org.hiraia.tala.offline.test
adb -s <emulator-serial> shell am instrument -w -e walkPhase cold org.hiraia.tala.offline.test/org.hiraia.tala.offline.OfflineInstrumentation
```

The cold phase requires a saved success receipt, matching source and a different
PID. Before establishing the session it installs a process-local transport that
refuses every HTTP request. It restores the encrypted account binding, reads
each plan and guide, presents every synthetic slide with decoded local images,
rehashes the saved PDF/PPTX, and reconciles unique files and logical bytes. The
save phase checks cross-pack hash deduplication. Each phase reports observed PSS
samples, not a claim of continuous peak-memory measurement.

This proves the Android reader component when executed. The transport is fake,
although WebView, Keystore and persisted files are real; it is not evidence for
Expo navigation, the system document chooser, native interrupted/failed batches,
physical storage exhaustion or all whole-app acceptance cases. Those remain
separate native checks. No phase silently clears earlier test data or retries.
