# Offline curriculum candidate — verification checkpoint, 30 November 2026

This candidate saves published curriculum pack plans, teacher guides and slides
on demand. It is **not released**. The live demo.21 website, desktop 0.1.0
installers and Android demo.1 are unchanged. Candidate identities are desktop
0.2.0 and standard Android 1.0.0-demo.2 / code 2 / `com.hiraia.tala.next`.
The Android experimental QVAC identity/version is unchanged.

The full source base is guarded `58de59934bda13f22c22b20a8e38b1778acbaa0f`.
Release/integration owner 12af retains publication, native preview tags and the
existing Android signing key. This checkpoint requests source/security review,
then synthetic native verification, not production publication. No new signing
identity, dependency, root lockfile entry, service or credential is introduced.

## Scope

First activation saves the actual pack representation and its required drawings,
checked slide pictures and fonts before opening. The original plan/guide/slides
renderers and presenter are reused. PDF and PowerPoint exports have separate,
prominent download controls, measured bytes and explicit file-copy controls.
They are not embedded in installers or counted as saved in-app slides.

The local catalogue also exposes individual plan/guide/slides activation, so the
Android reader does not depend on the hosted website to browse and open packs.
Settings offers Grade, Term, their intersection, subject and language edition;
it previews the exact editions and upper-bound remaining transfer before a batch.
Two transfers run at a time. Shared hashes are fetched once per account, valid
files are reused, and pause/cancel/failure retain completed files and partial
authenticated chunks. Retry is explicit. A changed source keeps the last good
material until its replacement verifies and commits atomically.

Counts describe available published weekly-pack **language editions**, including
labelled drafts, not target curriculum weeks. Saved and partial counts derive
from verified local payloads. App runtime storage is separate. Browser quota is
labelled as browser quota, and browser persistence/site-data-clearing limits are
explicit. Local removal changes no cloud record. No expiry or LRU removes saves.

Per the release owner's scope ruling (bridge e4a6a8dc), teacher-owned lessons,
owned decks and private uploads are outside this candidate. Existing owned
lessons already use their account's local sync store and say “Saved on this
device”; this work does not relabel them online-only or copy them into pack
storage. The release owner will raise the distinct owned-deck follow-up with
Luis. No offline AI, destructive merge or full offline account-sync work is added.

## Evidence and limits

| Area | Executed evidence | Still required |
|---|---|---|
| Published plans | Real cohort: 5 days per pack after cold browser restart without networking; Windows both synthetic packs and both Macs Science cold read/export | Mac Mathematics cold reopen; Android runtime; native real-cohort coverage |
| Published guides | Real guide text, 16 background paragraphs, original PDF hashes; Windows both synthetic guides and both Macs Science cold read/export | Mac Mathematics cold reopen; Android; interactive Save UI |
| Published slides | Real browser: 98 slides, 53 local image uses, notes and original PPTX hashes; Windows both synthetic packs cold read/present/export | Both Macs remain fullscreen after Escape; Android; external Office opening |
| Account isolation | Browser logout/switch/return; vault controls; Windows native account-switch walk; all three native OS-protection preflights | Mac account-switch walk; Android Keystore runtime |
| Batches/updates | Browser interruption at 65,536 bytes, identity resume, selection intersections, dedup, partial success; Windows per-type interrupted replacement, cold old-copy reopen, pause/cancel/resume | Mac batch cases; Android; device memory/storage |
| Storage failure | Browser quota/unavailable-storage faults; Windows per-type injected ENOSPC/EACCES preserving good files | Physical disk-full behavior; Mac/Android runtime |
| Worker | Actual browser failed update, atomic successful update, cold runtime reload, kill switch; four lifecycle fixtures | Other browser engines |
| Layout/copy | EN/FIL, 1366/390/344/717 widths, measured 44px controls, private screenshots | Assistive-technology and physical-device interaction |
| Desktop | Offline-5 Windows 22/22; offline-6 failed all three, exposing a hung Mac fullscreen exit and a separate Windows resume race; latest local controls below | All three native platforms on the new source and a passing complete set |
| Android | Signed validation APK at e3efe2a8; disposable real-input test APK at 475f6763 compiled by owner; attempt 1 refused a prerequisite, attempt 2 stopped at a SystemUI ANR | Corrected host-driver run, actual cold read/present/system-save result, and whole-app acceptance |

The current real-cohort browser walk passes **27/27**. The synthetic walk passes
**28/28**, including the synthetic source-update scenario. Both record zero
non-loopback Chromium TCP connections, a verified local health nonce and a
zero-user temporary database before local synthetic registration. The real walk
reconciles 12 saved materials, 60 unique files and 8,314,958 logical bytes.
Its draft source and generated demonstration video stay private, outside Git.

Server tests at the prior runtime checkpoint: 385 passed, one existing skip. Web tests after the UI correction: 210 passed. Web/server
type checks and the Next production build pass. These are local source checks,
not native parity evidence. The server tests carry their own small synthetic
fixture; production host builds need no desktop directory.

The [sanitized local receipt](evidence/offline-local-verification-20261129.json)
contains report hashes, result counts, source-file hashes and explicit limits.
Full private receipts/screens/video remain in the task handoff directory on
b11-002. No signed-in-only teaching text/PDF/PPTX has been committed to the public
repository or made accessible to a GitHub runner.

The latest completed native run is [offline-6](https://github.com/helloluis/hiraia/actions/runs/46296144572),
source a46982e9. All three jobs failed and the complete set was withheld. Intel's
ordinary exit worked, but its first rapid cycle left `exitFullscreen()` unsettled
for over ten seconds with a visible modal and DIV fullscreen. Arm64 failed the
ordinary lesson presenter in the earlier feature walk. Windows passed both decks'
ordinary and rapid presentation checks, then reported `no_pending_material` on a
slides-update resume after restart. That does not establish loss of retained
bytes: its cold old-copy read had already passed. The previous promise-only
Presenter changes are not accepted for integration as they stood.

The replacement observes actual fullscreen state independently of promise
completion. If exit stalls while fullscreen remains, it keeps the stage visible
and restores input after three seconds for an explicit retry. If entry never
reports any change, a bounded close is allowed only outside fullscreen; a later
entry restores the modal/content before requesting one exit. On macOS the desktop
window uses Electron's current-desktop simple fullscreen for HTML presentations,
without queuing native Space transitions. A teacher's pre-existing native
fullscreen remains theirs. This main-process change still requires native proof.
Traces cover both feature and offline walks, including modal restoration,
request/settle ordering, real window bounds and ordinary/rapid exits.

Separately, a local reproducer shows that account verification temporarily locks
the vault and can expose an empty public job view without deleting the private
job. The desktop now waits for the bounded verification decision before reads,
notifies views when it finishes, and cancels superseded checks. A reproduced
initial-disk-lock race also fixes the verification epoch capture so a later
logout cannot be absorbed into an older verification. Cookie and account guards
remain mandatory. This is a reproduced mechanism consistent with the Windows
failure, not a claim that the previous native trace proved its cause.

Current local validation and exact limits are recorded in
[evidence/offline-observed-state-20261130.json](evidence/offline-observed-state-20261130.json).
Fourteen actual-component controls use simulated browser fullscreen; they do not
prove macOS behavior. The next preview must pass both Macs, Windows, the complete
set, and the release owner's review before any candidate integration decision.

Android remains a separate exact-source validation. The owner built
`e3efe2a83811587a3c2941f274b34c23c4b6cacd`, APK 23,232,971 bytes,
SHA-256 `05b2447a79a959b1022d1fa02b6e29374cc039473c9af4619a79ecb73fa27b11`.
All eight packaged reader assets were independently matched. Disposable real-input
module source `475f6763` binds those exact bytes and runtime. Its compiled test
APK is 86,228,008 bytes, SHA-256
`1163dc88d1dac8fc32e98bb61b9861fc38e44aae8bf001f98ef25ba764719dd0`.
Attempt 1 stopped before a phase on a stale emulator setting. Attempt 2 passed the
same-account session check, then a SystemUI ANR blocked its first real tap; the
host also misparsed non-raw instrumentation output. Host-only correction
`53ffe3842` requests raw output, retains failed JSON and adds focus checks.
The existing APK is not rebuilt or relabelled as coming from that host commit.
No newer Presenter is substituted into it. Module and full-app acceptance remain
open; the release owner alone executes the next reviewed run.

## Security and platform design

- Desktop: app-managed encrypted files, 64 KiB authenticated resumable records,
  OS-protected account keys and secure-cookie binding. A key is never stored with
  Linux's plaintext fallback. Logout/account switching revoke an active read.
  Sandboxing, context isolation and web security remain on; Node remains off.
  IPC validates the owning main frame, origin, action and input. The custom scheme
  serves only an explicit reader/font allowlist, never arbitrary files or URLs.
- Browser: encrypted account-scoped IndexedDB copies, nonextractable keys,
  generation-bound session hooks and cross-tab locking. The `/offline/` worker
  caches only the public entry and same-origin immutable runtime assets. It never
  caches an API/account response. Material data is separate from runtime caches.
- Android: fixed local HTTPS-origin WebView, remote navigation/windows/network
  loads/file access denied, restrictive CSP and a bounded native bridge. Auth
  tokens stay in native/RN code, never the WebView renderer. Keystore-encrypted
  files live in app-managed no-backup storage. SHA-256 and export transport use
  64 KiB chunks; native export verifies size/hash before the system save chooser.
  Saved files survive an ordinary app restart; uninstall/removing app data is
  not promised to preserve them. See the module's security/test README.

The shared portable download controller lives under `tala-web/features/offline`.
Desktop packaging copies its exact bytes into the app bundle before tests/build;
no runtime import escapes the packaged archive. Android consumes the same source.
This placement preserves the production host's supported sparse folder set.

## Compression decision

Use standard per-file gzip only for initial JSON transfers of 1 KiB–4 MiB.
The dedicated response is `application/gzip`, without `Content-Encoding`.
Decoded size and SHA-256 are authoritative. Resume is an identity suffix at the
decoded persisted offset. Images, WOFF2, PDF and PPTX remain original transfers.
Unknown encodings, gzip with a nonzero offset, decoded overflow, CRC errors,
truncation, trailing garbage and extra nonempty output are rejected. Empty
concatenated-member handling depends on the standard decoder: the measured
Chromium/Electron Node 24 rejects it; Node 22 accepts it with identical decoded
bytes. Exact decoded size and SHA-256 remain mandatory on every runtime.

The two measured JSON documents shrink **157,053 → 38,455 bytes**. Chromium median
decode times are **3.0 / 0.9 ms** over five iterations. Its aggregate process-tree
RSS peaked at 331,620 KiB from a 309,472 KiB baseline; precise reported JS heap
peaked at 3,906,817 bytes. This includes negative controls and is not an Android
memory measurement. The two sample viewers also deduplicate 91,888 font bytes.

Eight lossless PDF copies shrink **18,516,216 → 16,720,830 bytes (9.70%)**, with
extracted Unicode text, decoded content and 172 page-render comparisons unchanged.
No optimized derivative replaces the published originals in this candidate.
See [compression measurements](COMPRESSION-20261129.md) and
[the transport contract](OFFLINE-TRANSPORT.md). The owner's whole-library sizing
and original-guide contents/sample-link answers remain separate delivery items.

## Build, test and review route

1. Review the exact source, shared append-only patches, synthetic fixture rights
   and tag triggers. The common gate source stays byte-identical to the guarded
   base. No CI job creates its own rights/trigger approval.
2. Preserve the reviewed branch on GitHub. The release owner attaches the external
   review JSON to an annotated `tala-desktop-preview-*` tag using the existing
   check-in markers. The normal preview runs no production verification steps.
3. Hosted Windows/macOS jobs build/install, run existing shell and feature walks,
   then `test/offline-native.cjs` against the committed synthetic fixture. The
   collector requires all native offline checks, source binding, real OS key
   protection, cold zero-network evidence and completed teardown for all three.
   A missing platform withholds the complete set; nothing changes `latest`.
4. Android source/security review comes first. The owner builds/signs the standard
   demo.2 candidate on b11-dev with the existing demo key and full guarded source.
   The release owner's deploy-kit `tala_checkin.py build-apk --variant demo`
   verifies the common gate and records the authoritative `tala-android-build`
   receipt around `build-demo.sh`. The inner script builds the public reader
   runtime without duplicating that gate or receipt. No key crosses the bridge.
5. Only a concrete tested complete candidate returns for Luis's specific new
   publication approval. Demo.21 approval does not authorize this offline release.

Local source commands: `npm test` in tala-desktop; `pnpm test` and type-check in
tala-web/server with their existing pinned dependencies; `next build` before
`node test/offline-browser.cjs`. The browser walk defaults to a <1 MB synthetic
fixture. Real samples require explicit reviewed private directory variables.
`scripts/check-offline-android.py --help` describes the compile-only prerequisites.
The native harness requires a real OS secure store; it must not be made to pass
by weakening encryption or using a mock keychain.

Attempt history is retained in OFFLINE-MATERIALS.md and the private raw reports.
There is no pending synthetic-account permission or cleanup decision. The old
five accounts remain by Luis's retention decision; this work used only isolated
temporary local accounts. `waiting_for_user`: none. Native review/verification
is the next technical step; production approval is a later concrete decision.
