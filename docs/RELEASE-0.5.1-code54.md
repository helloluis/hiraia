# Hiraia Science 0.5.1 / code54 — published 2026-11-24

Published and independently verified at **13:50:01 UTC**. Owner: `229734b9-2752-4a18-bdf2-908173ecc103`. Luis explicitly authorized this tested release. Both APKs are candidate16; no candidate14/15 results substitute for their native acceptance.

| Platform | Public APK | Bytes | SHA-256 |
|---|---|---:|---|
| Android ARM64 | [Download](https://assets.hiraia.org/models/hiraia-v0p5p1.apk) | 410807071 | `0ec1821c18973cc92413e7b1c066d3b10c1f796de30942ac73ab3db0e6e3b216` |
| ChromeOS Preview ARM64 + x86_64 | [Download](https://assets.hiraia.org/models/hiraia-v0p5p1-chromeos.apk) | 496466472 | `4c4c96bbc662b43697fba7228802946cf6be905205306c4c357f2a3fb8f0c1b6` |

Both identify as `com.hiraia.app`, version `0.5.1`, versionCode `54`. Both retain signing-certificate SHA-256 `40d750d5576cb59c311c7ba713403e065b934967d7a7d1bc80652e1167a20c35`, independently compared with the actual published code53 APK. Install over the existing app; uninstalling would discard local student data. Automatic/manual in-app APK discovery and OTA remain intentionally disabled, so installation is manual.

App source: `baeb9fe251797e7cc3c2e6ed517de690e5347719`, branch `agent/apk-recovery-20261123`, worktree `/home/b11/code/hiraia-apk-recovery-20261123`. Canonical source digest: `8bd382d7a8e58645314bd8f3734282f25722ec4ebd610ec1a5543bb13fa20b7d`. Website product change: `db18d36d1`, branch `agent/science-code54-publication-20261124`. Later documentation commits do not change those build identities.

## Repository map and diagnosed regressions

| Repository | Role |
|---|---|
| `/home/b11/code/hiraia` | Science monorepo; `packages/mobile` produces the APK served by hiraia.org. The shared dirty checkout was preserved. |
| `/home/b11/code/hiraia-language` | Voice research and accepted model inputs; not the Science APK producer. |
| `/home/b11/code/hiraia-stories` and `/home/b11/code/hiraia-reading-app` | Separate Reader application; its sources and publications were preserved. |
| `/home/b11/code/hiraia-reading` | Reading research/content/site; not the Science APK producer. |
| `/home/b11/code/hiraia-card-viewport-20261120` | Verified shipped Science code53 source, `03ccb8edb`. |
| `/home/b11/code/hiraia-v05-android-integration-20261110` | Login/voice work thread; integrated its reviewed functional commit, not its dirty worktree. |

The investigation covered refs, history, stashes, reflogs, Paseo work directories and owner handoffs. Integration retains current remote-main ancestry `3176662c4` and the complete code53 release snapshot, including all144 sealed code51 overlay paths. It does not use the partial64-path enrollment snapshot.

The actual production baseline was already **0.5.1-rc.2/code53**, not the initial report's code51. Its immutable APK SHA-256 is `d467841d24baeb91eeca98b39cd779564151c4e5e0fa102cdcfe5ad1758d3532` (238803509 bytes). The old `hiraia-v0p5p0.apk` remains the historical code51 artifact and was not overwritten.

- **Login:** code51/code53 restored the last profile and skipped conscious selection. The reviewed code52 change `6666dff4`, integrated as `f0c52bd37`, adds native process-session gating and the supported-language greeting. Cold starts require profile choice even with one profile; background resume retains the current screen. Relevant paths: `packages/mobile/src/profiles/`, `src/app/_layout.tsx`, and native `ProfileSession.kt`.
- **QR and typed classroom code:** code51's RC branch skipped all of `startTelemetry()`, which also prevented Tala initialization. Code53 already repaired this with `startTelemetry({ uploads: !V05_RC })` (`1b30c5765`/`cfa90759e`). Integration preserves that fix and its tests. Relevant paths: `src/tala/TalaSettings.tsx`, `src/tala/nearby.ts`, `src/telemetry/index.ts`, and `modules/hiraia-tala/`.
- **Voice interface:** settings/onboarding still exposed obsolete downloads and R0 selection. This edition includes both accepted expanded-mini models, hides those controls and the diagnostic route, ignores persisted R0 choices, and rejects R0 loading. Relevant paths: `src/voice/VoiceDownloads.tsx`, `src/voice/v05/VoiceChoice.tsx`, `runtime.ts`, and their onboarding/settings callers.

## Integrated fixes

Code53's readable card viewport, native RNGH overflow correction, classroom startup repair, and ONNX1.31.1 pin are retained. No newer functional owner handoff was dropped. Preview-only cosmetic commit `182a7a44` remains excluded because its owner explicitly marked visual approval pending.

Evaluation also found and repaired Reanimated native callback teardown races (`1f9213c35`), leaked Expo async queues (`59d221fc7`), unreleased native audio players (`616fbeda5`), automatic permission re-prompts after denial (`827b432b6`), and SQLite teardown skipping cached connections (`68becf45f`). Native builds now fail if patched Expo Core/SQLite source is replaced by a precompiled AAR (`4daf27f83`). The last change, `baeb9fe25`, visibly labels the existing button **+ New User**, preserving its style and creation action.

The included English model SHA-256 is `d91cb0d3229a93b550042fee551297acab5f474e6695a2431ad56413d9a18225`; Filipino is `dade54f95eb8104eafd7f8db9910d24c97c2ebe3b8b8a7a62b8184e65cf77ae0`. Accepted weights, frontend configuration, content and artwork are pinned. Both actual bundles have SHA-256 `cb24ebbde45c10925983d3ad3513975f23073f311a59cca02c65543feef39155`. Android runtime is `58501b9e3c8c6ea71baab9cdc9226924950f1ca7`; ChromeOS runtime is `63626babe10ddeb45954a3739d4a30a7b5e5cade`. The New User change altered JavaScript but correctly retained the native fingerprints.

## Verification on the final signed bytes

Evidence root: `/data/hiraia/apk-recovery-20261123-229734b9` (abbreviated `T` below). `T/app-releases-16/native-acceptance.json` records20 required passed checks with hashes.

| Check | Result and evidence under `T` |
|---|---|
| Source/model gate | New seven-stage gate for candidate16:45 cases,111 draws, zero failures. `label-new-user-16/gate/receipt.json`; regression SHA `9d63e32fd0c189cb1cf1353e6cbecdcd7c68019ec9daea45b887671c8b046910`. Mobile typecheck and21 focused picker/greeting checks passed. |
| Packaged native code | Both signed APKs independently prove the SQLite snapshot/per-close catch, Expo normal/exception `quitSafely`, Reanimated guard/JNI with exact strip replay, and all28 QVAC worker bindings for each ABI. `app-releases-16/{android,chromeos}/signed-{packaged-repairs,qvac-proof}.json`. |
| Login and label | Fresh install, actual new-profile creation, single-profile cold selector, same-process HOME resume, Recents close, and visible New User label/tap at normal and1.5 font scale passed. `native-16/evidence/{phase1-receipt.json,new-user-label/receipt.json,recents-final/receipt.json}`. |
| Reload stress |20 warm switches and12 cold starts passed without Hiraia crash/ANR, retaining one settled active VFS handle for each current database and one Expo queue. `native-16/evidence/profile-stress-20-12-native/receipt.json`. Warm RSS varied727208–787896 KiB; flat memory is not claimed. |
| Both voices / no R0 UI | Offline English/Filipino speech used exact model hashes with nonzero22050Hz audio. Completion, stop and profile switch during playback released players. R0 controls were absent in onboarding/settings. An upgraded persisted R0 preference stayed stored but was ignored. |
| Classroom | Camera denial/retry, invalid QR, valid QR, location/Nearby denial and resume recovery, typed code and Nearby delivery passed. Six learning events across two profiles arrived exactly once with identical payloads and empty classroom queues. `native-16/evidence/classroom-student-final-classroom-verification.json`. Resolution limitation below. |
| In-place upgrade | Actual public53→signed54 preserved62 rows across22 tables/3 databases, first install time, profile/history/settings and classroom binding. One pre-upgrade queued event arrived exactly once after explicit Sync now; no re-enrollment. `native-16/evidence/upgrade-preservation-receipt.json` and `upgrade-delivery-receipt.json`. Immediate automatic delivery is not claimed. |
| x86 companion | Exact signed ChromeOS APK ran as x86_64 on an Android16 emulator; both voices, two warm reloads and a cold selector passed. `native-16/evidence/chromeos-smoke/receipt.json`. |
| Publication | Full independent public downloads matched size, SHA-256, version, certificate, runtime and ABI. HTTP200/206 checks passed. Public browser checks at393px and1280px verified visible links/hashes, manifests, FAQ, and no hydration/missing-chunk errors. Tala/Windows catalogs and OTA responses were unchanged. `publication-14/public-downloads/receipt.json`, `recovery1-immutable-recheck.json`, `public-recovery1-web-verification.json`. |

## Iterations, limitations and retained failures

Candidate13 was interrupted by measured systemd-oomd memory pressure, including05:43:37 UTC; the bubblewrap warning was not the diagnosis. Builds moved to the existing b11-002 child with exact source/input checks, sequential stages,8GiB soft/12GiB hard memory bounds, no swap, one CPU/worker, Gradle4GiB heap plus1GiB metaspace, and Node3GiB. The watchdog remained enabled. No peer process or worktree was altered. Model evaluation used local inputs; monetary compute cost was not measured.

Candidate14 was rejected because dependency aliases caused four required QVAC libraries to be omitted. Repairing only the owned dependency layout restored all28; the verifier rejects14 as a negative control. Candidate15 was superseded by the requested New User label. All failed artifacts/logs and earlier native results remain historical. Candidate16 received its own source gate, builds and signed-byte acceptance.

**All native evidence is from Android16 emulators.** ARM APK tests used `libndk_translation`, a static camera image and simulated Nearby radios, with production networking blocked. No physical Android camera/radio/audio, native ARM soak, Chromebook hardware or human pronunciation check was performed.

The dense teacher QR failed in the reduced emulator's actual640×480 analyzer after three recorded image attempts. Restoring its original display configuration made CameraX select1280×960; the same signed APK then passed scanning and permission tests. This does not prove low-resolution or physical-camera reliability. See `native-16/evidence/qr-resolution-reassessment/reassessment.json`. Typed classroom entry remains available. The inherited Settings hardware-keyboard focus/Escape/Space issue also remains.

Website typecheck and production build passed. Repository lint was already broken by project-metadata/configuration issues. With task-local metadata and unchanged rules, the baseline had1944 errors and the candidate1941, with no new diagnostics. This is not a clean-lint claim.

## Publication and rollback

The first website activation automatically rolled back because the verifier wrongly expected a legacy ChromeOS path to redirect. Its pre-existing behavior was404; the actual website uses the valid versioned asset URLs. Both website and aliases were independently confirmed restored. The corrected recovery retained all previous evidence and the same immutable APKs/build; it changed only that baseline expectation and used a separate backup/receipt. Recovery completed13:50:01 UTC.

Final transaction: `T/publication-14/recovery1-transaction.json`. Production: `b11-apps`, `/root/hiraia/packages/web`, `ovh-hiraia-web.service`, build `ptWtTpvyZQxtWO_wqfZpw`. Rollback backup: `/var/backups/hiraia-publications/science-code54-20261124-recovery1`. The original code53 APK, prior source/build/catalogs and mutable alias bytes/headers are retained. The complete rollback procedure is in `deploy/code54-20261124/README.md`.

No inference, telemetry, Tala, Reader, database, nginx, credential or launcher change occurred. All owned test emulators and the private preview/tunnel are stopped. The shared deployment lock is released. No release approval remains pending; the physical-device and low-resolution QR limits above remain open.
