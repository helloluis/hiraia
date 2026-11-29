# Tala offline materials continuation — confirmed 29 November 2026

Lead remains Astra, b11-002:648960f2-bdb0-446e-b241-210032e302ff.
Release/integration owner remains b11-dev:12af59a8-bcb2-4b40-af9b-da62a716244d.
Delivery thread: ddb4d22d-ceed-4509-a864-0d4dfd12f047.

Luis, 19:58 Asia/Manila, rq_mak6xtbp, verbatim:
> I think we need to make it very obvious when a lesson plan, guide, or slideshow is online only. And of course the act of clicking on it should download it locally and preserve it. I guess I'm fine with not packaging the PDFs and PPTXs with the downloads but we need to make it very easy to grab them too

Luis, 20:00 Asia/Manila, rq_48hghuan, verbatim:
> Additionally, we should have a Settings menu that identifies how much of the curriculum sssets is already downloaded to the local install, and give the teacher the ability to download the packs either by Grade or by Term. We should also figure out a compression mechanism that will bring the download size down, I'm sure those PDFs will compress quite easily.

This is the combined confirmed brief, replacing the earlier unconfirmed preview. Both
quotes and the complete scope were sent once to the release owner: bridge277fa8cdd1cb4b42b78328789ef06994.
Shared paths were assigned by release owner in bridge0d004d9127bf454582045c7be75aa201. Product worktree:
/home/debian/code/tala-wt/desktop-offline. No new product worker or model/account substitution.

Implementation, build and verification are authorized. NEW PRODUCTION PUBLICATION IS NOT.
The published demo.21/0.1.0 artifacts and approved installer hashes stay unchanged.
Final candidate returns to the release owner for one specific release approval.
No offline AI/models, full account synchronization, private-data exports, whole-library
generation, production original modification or full PDF/PPTX bundle in installers.

## Requirements and evidence checklist (all pending at intake)

- [ ] Lesson plans: prominent online/local state; first activation saves usable plan
  and dependencies then opens; restart + network disabled BEFORE reopen works.
- [ ] Teacher guides: first activation saves and opens actual published guide;
  persists across sessions; conspicuous PDF access with measured size/progress.
- [ ] Slideshows: actual deck and all image/font/media dependencies; offline reading
  and presenting; conspicuous PPTX export, distinguished from saved in-app deck.
- [ ] Shared EN/FIL UI: Online only, Downloading, Saved on this device, Failed/Retry,
  Partial, Update available from verified persisted local bytes. Text and icons,
  accessible/mobile/foldable layouts, existing branding/content unchanged. No fake
  percentages, expiry or LRU eviction of deliberately saved materials.
- [ ] Settings / Offline materials: actual published inventory denominators,
  complete/partial packs, asset/file counts, logical bytes, estimated remaining
  transfer and exposed available storage; runtime size separate. Honest language,
  subject, grade/term coverage; no missing/unbuilt week implies available pack.
- [ ] Grade, Term, intersection, subject and language batches: exact inclusion and
  estimated transfer/storage first, deduplicated manifests, skip valid files,
  bounded concurrency, pause/cancel/resume, retry only missing/failed; retain
  successful items on failure; expose network/storage failures. Never silently
  fetch whole library. Discover saved content offline; explicit local-only removal.
- [ ] Updates: preserve previous good copy until atomic integrity-checked replacement;
  never overwrite a teacher's edited exported file.
- [ ] Compression: reuse owner's read-only inventory, measure representative and
  whole-set transport, content-hash dedup and lossless PDF optimization on copies.
  Report baseline/optimized/transfer/installed bytes, time/peak memory, integrity
  and asset-type effects. No archive-manifest-only complete claim or assumed savings.
- [ ] Quality: supported mechanisms/readers, original provenance/draft labels,
  searchable/selectable text, Unicode/math, page order, notes/links, illustrations
  and small labels/diagrams. Extracted-content and rendered-page comparisons,
  actual-reader reopening where available. No lossy/downsample/raster alternative
  without a specific quality acceptance; no paid model/service/content rewrite.
- [ ] Windows/Mac: durable managed store and actual offline entry/viewer; hosted
  shell alone insufficient. Keep sandbox/contextIsolation/webSecurity/Node off,
  minimal validated IPC, strict origins/schemes, URL/path validation, account-scoped
  access, hashes/atomic files, no execution of downloads.
- [ ] Web: actual browser parity, persistence request, durable file-save options,
  eviction/site-data-clearing limitations explicitly stated.
- [ ] Android: inspect old published demo.1 and current source, implement matching
  candidate with authorized tooling where possible; identity/signing lineage kept;
  responsive bounded memory/storage. No native claim from a browser test.
- [ ] Account safety: private saved lessons do not cross accounts; local retention
  distinct from cloud sync; retained synthetic QA only, no real teacher changes,
  copies or destructive offline editing/merges. AI remains online and labelled.
- [ ] Per-type acceptance (plan/guide/slides separately): first save, close/relaunch,
  offline BEFORE reopen, read/present/export, interruption/resume, failed/partial
  batch, storage full/unavailable, update, account switch and local removal.
- [ ] Settings count/byte reconciliation; Grade/Term/intersection; duplicates fetched
  once; optimized-content equivalence. Native/browser/simulated results separated.
- [ ] Runnable candidates, screenshots/short offline demonstration, actual tests,
  compression table and explicit remaining platform gaps; handoff for approval.

## Existing open loops and history

- Release owner owes final bundle-size measurements and actual teacher-guide PDF
  inspection/content/sample links. This implementation does not replace those answers.
  Preliminary owner per-file figures: A +180.6 MB Windows/+181.5 MB Mac+Android transfer,
  +210.1 MB installed; A-lite +20.6/+21.8 MB transfer/+48 MB installed; all exports
  +852.3/+886.7 MB transfer/+1006.9 MB installed. Treat as sizing note, not final product.
- Synthetic cleanup CLOSED by retention, rq_df5s6vtq. Never re-ask, delete retained
  fixtures or recreate the already self-deleted production-check cohort.
- The five accidental production registrations and withdrawn local-only claims remain
  in existing incident history. Synthetic allowance rq_czqd79ie does not rewrite it.
- Preserve all desktop attempts, native limits and production approvals from STATUS,
  CANDIDATE and PUBLICATION-20261129. Owner AI fixture remains consumed; no replay.
- After two identical failures, change conditions/evidence before retry. After three
  failed approaches, explain findings and next rationale. Inspect uncertain writes.
- waiting_for_user: none at intake. Publication approval is a future concrete candidate
  decision; current path coordination is with release owner, not a duplicate user ask.

## Separate preservation lane

The coordinator 068a8245 explicitly retains this assignment alongside product work.
Retention docs preserved in 49aca3779d6f4ed9c0dd896dea71fdde6dfae870.
Full worktree desktop-checkin, branch audit/tala-desktop-checkin-20261129, base merge
5cc084c7abf7acb4638f5e86ae10d87ca07134e5. Gate candidate 5fc9f50aabd76bc1c9bfc4ed8bc7677e5204acb9
passed 12 common Python, 19 desktop Python and 18 Node fixtures; coordinator reviewed
and handed the bundle to the integrator. Remote integration/readback is pending, not active.
Bundle SHA-256 5172ed86082122cd306655a5272199fe8b9bf7fc9e841d3cf92182a8f477477d.
Common v2
pins: checkin_gate.py eddf0a48f15dc02507e1a6d7a1d914f5d0b0bdd0321db0ca991b017c7ebda285;
test_checkin_gate.py 7b26a966c8bb17aa480b5ff8571888f4759a3f3e1d9d447e4a4ad148e4d54cff.
No product tag, native build or deployment is authorized by the gate task.

## Assigned paths and inputs (29 November, release owner)

Develop at base 5cc084c7; move onto the owner's exact guarded next-release tip before
the candidate. Exclusive paths: desktop package; web features/offline, library,
additive settings, data/packs.ts and new i18n parts/offline.en.ts/offline.fil.ts;
core contracts/offline.ts; additive server modules/packs routes; tala-mobile.
Owner merges shared contract exports/API entries, i18n registration and pack-deck-only
slide hooks. Own-upload paths remain with uploads owner. No root manifests/lock/config,
deploy kit, library data, existing i18n parts or older Hiraia/Tala packages are assigned.
New dependencies require owner coordination. Filipino strings need Filipino-owner review.

Android build/sign route: b11-dev's existing Tala-next demo key, retained there by the
release owner. b11-002 may build unsigned/debug emulator candidates only; never replace
the published key. Expected next candidate ID com.hiraia.tala.next, demo.2/code 2, subject
to the reviewed candidate build. A web deployment cannot update demo.1.

Reviewed input export tala-offline-inputs-20261129: SHA256SUMS
a476f386fbe50698743e37be08c212ed8302371edce5c38fdae37921670548a4.
Contains signed-in API catalogue/details, 10 manifest-checked published PDF/PPTX samples,
whole-library sizing and teacher-guide inspection. Samples are AI drafts; preserve labels.
214 published guide PDFs total 643,933,893 B; 94.7% is embedded lossless slide pictures.
Existing per-file compression gives roughly 572–580 MB, not a new optimization result.
No new production scan or content mutation is needed. Inputs stay outside tracked source.

Owner preserved demo.21 artifacts and four runs' logs under a private local directory
on b11-dev, with hash/size readback. Sanitized logs and manifest are bridge-exported.
That initially had one local copy. Owner bridge d97ae0d subsequently reports a
verified private offsite snapshot `20261129T130527Z-d78601d275f4` in hiraia-archive:
11 files / 739,573,463 bytes, including both complete sets, three native evidence
zips, four sanitized logs and manifests. Raw logs excluded. Existing scoped
credentials stayed in place. Owner upload/verify had zero errors and its full
read-only restore matched all 11 file sizes/hashes. This lane fetched and hash-checked
the reviewed manifest (`9abc6129eeb25b654e18043b9f186ed31fadce9502562718db6f7dfa63539722`),
receipt (`727c0505656c998286a3cbf6781543760ab34479a32d8761b2cc2e3a4332d2d7`),
verify result and 11-file restore comparison (bridge bebd4834). Upload, verify and
restore were done by 12af at 13:05–13:07 UTC, not by this lane. No extra archive action.

Current implementation (WIP): encrypted desktop and IndexedDB material stores,
shared bounded batch controller, source-bound inventory/asset routes, actual local
reader bundle, first-open save UI, separate PDF/PPTX copies, Settings/filter/selection
surface, narrow runtime worker, and OS-protected desktop account-key boundary.
These are uncommitted candidate code, not published behavior or a completed claim.

Local evidence so far: desktop storage/batch tests 15; vault 2 (simulated OS
protector, explicitly not Keychain/DPAPI evidence); browser-storage/session/worker
fixtures 17; server manifest tests 5 plus HTTP routing/visibility/offset test 1.
Web/server type checks and Next production build passed. Existing Linux Electron
shell checks 10/10 pass with the new preload; this does not prove the new offline
viewer. Main runtime bundle is about 1 MB before installer compression. Native
Windows/Mac offline tests, browser cold-reopen walk, Android implementation/build,
complete compression transport measurements and release candidate remain pending.

Shared integration patch d30e5d5d14c7238a201b97ee0cfc18f834761672eaad46604b7d479153b667c8
was authorized by 12af (f12ebf3f) for this candidate checkout's local tests only.
Final shared-line integration stays with 12af. Reconciled Filipino r2 is copied
byte-exact (55 keys, SHA-256 f3f4178873de2289b475bb1837c9fe998cf1f6d802072e9a449dce25c156d676),
still an editorial draft. The previous 54-key draft is not used.

Preservation lane closed its source read-back: common gate verified clean reviewed
2aafba3677ec3d1c9406ce55e81abb114869ffd5 against the actual audit branch on GitHub at
13:12:47.737014 UTC. The product candidate still must move onto 12af's exact guarded
next-release tip when supplied. No gate-task tag/build/deploy was requested.


## 29 November, guarded baseline and browser checkpoint

The product worktree is now on guarded next-release `58de59934bda13f22c22b20a8e38b1778acbaa0f`
(tree `a2e1676b8faecb6e2b34fb663ea58a6e2c8705a2`). All 62 pre-merge WIP file hashes were
preserved; a private read-back-verified ZIP checkpoint exists outside Git. Source was
fetched read-only over public HTTPS after SSH host-key verification refused; no trust
setting changed. The root lock stays `561eb926163ec08bcd719ec14cd98c01d6be5caaa890d3293022fd1dcb92ff45`.
The preservation task is complete; its old pending wording above is historical.

Browser run 8: **24/24 passed**, actual Chromium 159.0.8154.6 on Linux, an isolated
local Tala server and the exact original Science G5 / Mathematics G5 EN published
draft cohort. The server begins with zero users and a build nonce, the production-host
negative control returns 403, and measured Chromium TCP connections are loopback only.
No production walk or new production account was used.

Passed: first activation/save/open of both packs; original PDF/PPTX saved and exported
with exact original hashes; independent decrypt/hash/count audit of persistent files
and deduplication; EN/FIL responsive Settings at 1366/390/344/717; close/relaunch with
network disabled before offline entry; each plan, guide and slideshow read separately,
keyboard presentation and original exports offline; logout/account switch isolation;
gzip interruption retains 65,536 logical bytes and resumes with an identity suffix
after restart; Grade/Term/subject/language intersections; partial-batch success retention
and missing-only retry; original-account copies retained; explicit local removal leaves
cloud records unchanged and separately saved exports usable. Storage-full estimate,
IDB quota errors and unavailable IDB are **explicit simulations in the real browser UI**,
not physical full-disk evidence. Successful screenshots and reports stay private beside
the original cohort; they are not committed to the public repository.

Attempt history retained: run 2 exposed progress lost on session restore (fixed);
run 3 exposed inaccessible ambiguous select labels (fixed); runs 4/5 showed Chromium's
CDP quota override did not constrain the actual storage path (no third unchanged retry;
replaced by labelled fault injection). Run 6 passed 23 checks before gzip; run 7 passed
17 checks then raced the async partial-status render. Run 8 waits for that persisted
scan and passes all 24. No evidence from those failed runs was discarded.

The exact authorized gzip query delta `bac88ac7d2c732333356672b941c1af2cffa3d3c13a0e09b1ad0f37f4171267f`
is locally applied (owner bridge 644b24a5). Route checks cover unknown encoding and
nonzero gzip offset 400; signed-out draft 404; application/gzip, no Content-Encoding,
private cache; original decoded hashes. Decoder checks reject over-size, truncated,
CRC, trailing and extra nonempty streams. The measured Chromium decoder also
rejects an empty extra member; Node 22 permits that without changing the decoded
bytes. Exact size plus SHA-256, not a universal single-member claim, is the
cross-runtime integrity contract. Browser benchmark and whole-pack
comparison are measurement evidence, not Android memory evidence. See OFFLINE-TRANSPORT.

Current Android source adds a local Expo module, fixed-origin WebView, native Keystore
app-managed files, streaming fetch bridge without renderer credentials, original shared
reader/controller, Settings entry and logout lock. Four Kotlin storage/WebView classes
compile against Android 36; this is **not an APK or native runtime result**. Full Expo
module compilation, instrumentation, platform storage/memory checks, app build/signing
and the source-bound candidate are still pending. No new npm dependency or root lock
change. Existing demo.1 remains unchanged. Native Windows/Mac offline runtime evidence
also remains pending, despite the earlier hosted-shell evidence for 0.1.0.

Owner bridge fd764a5c rejects public distribution of the real signed-in draft cohort.
Hosted CI will use bounded clearly synthetic fixtures, under 1 MB where practicable.
Actual published-cohort verification remains local/private. No sharing-policy question
is needed while synthetic CI fixtures can cover the same behavior. Publication approval
is still a later concrete candidate decision; waiting_for_user: none.


## Current source-review checkpoint (29 November, after real walk 9)

See OFFLINE-CANDIDATE.md for the current acceptance matrix; the intake unchecked
list above is preserved as history. The guard baseline is 58de59934, and source
preservation is complete. No production change or new native build has occurred.
The release owner confirms desktop 0.2.0 and Android demo.2 / code 2 candidate versions
and retains the build/sign lane (e4a6a8dc). Published pack materials only: private
owned lessons/decks/uploads stay with their owners as a separate follow-up.

Current executed source checks: 42 desktop Node tests; 382 server passes + one
existing skip; 210 web tests; web/server and Android-reader type checks; Next
production build. Kotlin compiles six runtime classes plus instrumentation;
51 JVM boundary tests pass. Native Windows/macOS offline checks and Android
APK/emulator tests remain pending. Linux native preflight refused basic_text
OS storage before registration; no plaintext fallback or mock was introduced.

Browser real walk 9: 27/27, including all 10 daily plans, 16 guide background
paragraphs, all 98 presented slides, 53 locally decoded image uses, notes,
original PDF/PPTX hashes, cold no-network entry, account isolation, byte/count
reconciliation, partial transfer/resume, explicit removal and runtime lifecycle.
Synthetic walk 9: 28/28, including failed source replacement and atomic update.
Real draft teaching bytes and demos stay private; only the authored <1 MB
synthetic fixture is eligible for public CI.

Additional attempt history: synthetic 3/4 exposed a service-worker cache race;
installation now stages its own cache and only activation changes the pointer,
deleting only the previous active cache. Synthetic 5/6 failed the kill assertion.
A minimal real-browser probe proved our installed Playwright treats an async
waitForFunction predicate as a truthy Promise; assertions ran before activation.
The awaited, deadline-bound observation helper and its false/hanging controls
fix that; synthetic 7 passes 28/28. Adding the per-edition activation catalogue
made synthetic 8 count an extra catalogue heading as a saved record. Scoping the
assertion to the saved-material list fixes it; synthetic 9 passes 28/28. No failed
report was deleted and no identical loop was continued without new evidence.

The shared engine now lives in tala-web/features/offline/shared, preserving the
production host's supported folder set; desktop copies exact bytes into its
archive. Android verification/export use native incremental SHA-256 and 64 KiB
chunks, bounded bridge/network slots, and sequential asset validity scans. No
whole PDF buffer is needed for Android save-to-files. Source compilation and
unit controls cover this; device responsiveness/memory still need measurement.

The original five accidental accounts remain retained under rq_df5s6vtq. No new
production synthetic run, account cleanup or owner-AI fixture replay occurred.
waiting_for_user: none. Next is exact-source security review and native candidate
verification through 12af; new publication approval comes only with the tested
candidate.

### Native reader verification preparation after source review handoff

- Candidate source `a95c438e2` was sent to the release owner in bridge
  `945abcad77744172b546006c3920862a`, with private evidence separately in
  `fede982a80e2465eb2644af6d30e0a36`. No native tag, APK, deploy or publication
  was performed here. The owner reviews source/security before native execution.
- A test-only Android fixture generator now uses the real server inventory
  builder on the committed authored synthetic cohort. It generated 26 routes,
  16 unique payloads and 278,307 bytes; every blob passed size/SHA-256 readback.
  It rejects environment overrides rather than accepting a real/private library.
  Generated files live only in the ignored androidTest asset directory.
- Separate save/cold instrumentation phases require a different process ID and
  matching source receipt. Cold transport refuses before session restore. The
  test source exercises real Keystore/WebView/retained files, all three reader
  kinds, original export hashes, logical-byte accounting and hash deduplication.
  It does not claim Expo navigation, external Save UI or full native fault parity.
- The first compile identified an Int/Long mismatch in the test's PSS counter;
  changing it to Long made the six runtime and two instrumentation sources
  compile. All 51 JVM boundary cases still pass. No Android runtime execution
  has occurred; these additional tests remain pending the owner's build route.
- The initial committed local-verification receipt remains evidence for its
  original product/test hashes, not a native result or proof of these new tests.

### Preview offline-1 and owner review, 30 November Manila

- The owner reviewed and preserved `a95c438e2`, then `1ed558119`, on origin's
  `tala-v1-offline-materials`. Normal preview `tala-desktop-preview-offline-1`
  targets `a95c438e2`, with the owner's external review in its annotation.
  Run `46281326602` failed on all three platforms before any build. Checkout's
  tag-event fetch had replaced the local annotated tag with a lightweight ref;
  the source gate correctly refused it. Complete-set was skipped, with no
  installer or publication. This failed attempt is retained, not rerun blindly.
- Both jobs now fetch the original tag by name immediately before tag-review.
  The remote annotation/peeled SHA checks remain. A real local Git fixture
  reproduces the replacement and verifies that the exact annotation is restored.
- Owner finding F1: remove the redundant inner Android gate/receipt. The reviewed
  deploy-kit `build-apk` remains the sole source gate and authoritative
  `tala-android-build` receipt; `build-demo.sh` only adds the reader build.
- Owner findings F2–F5 remain open before publication: remote-frame offline IPC
  permissions, cached server inventories, unnecessary custom-scheme CORS, and
  runtime-dependent acceptance of an extra empty gzip member. No new publication
  approval is requested. Electron 45.5.0 was measured locally with Node 24.22.3,
  Chromium 156.0.8078.109; Node 22 source checks must not claim the same decoder
  rejection behavior without a separate test.

### Review follow-up and offline-2, 30 November Manila

- The owner accepted `668f0920d` and tagged `tala-desktop-preview-offline-2`
  (annotation `9057b1012ac547e3f7ed91d4dfb07a6f74679da3`). Run `46282221860`
  ended at 16:21:21 UTC on 29 November. All three tag-review steps passed.
  Windows then failed three POSIX publisher fixtures (`os.fchmod` absent).
  Both Macs reached the offline harness but failed its metadata read because
  Playwright's main-process evaluation has no global `require`. Complete-set
  was skipped. No native offline result or distributed artifact is claimed.
- The three publisher cases are now explicitly POSIX-only, matching the Linux
  publishing host; all still pass on this Linux checkout. The publisher, modes,
  compare-and-swap and integrity rules are unchanged. Other source gate and
  refusal tests still run on Windows. All 19 desktop Python tests pass locally.
- The offline harness uses `process.getBuiltinModule` for the three privileged
  test-driver filesystem accesses. An actual unpackaged Linux Electron 45.5.0
  probe measured Node 24.22.3, `typeof require === 'undefined'`, and matching
  synchronous/asynchronous reads, with all DNS denied before launch. This is
  main-evaluation evidence only, not native encrypted-storage or installer QA.
- F2: hosted-frame operations are restricted in the sandboxed preload and again
  in main IPC. Saved-content read/open/remove/persist/export are local-only.
  Online save opens a validated material id in the separate local window and
  returns no saved bytes. Hosted `/offline/` hands off; the Android WebView keeps
  its explicit local entry. Raw IPC, subframe and preload controls pass.
- F3: a bounded server inventory memo (8 entries, 64 MiB of viewer payloads)
  keys pack/language/content/manifest/review/visible metadata/font directory.
  Every request repeats authorization and current source binding. File size,
  inode, mtime and ctime changes invalidate it; actual returned bytes still pass
  size/SHA-256 checks. Controls cover cache hits, draft refusal, metadata changes,
  same-size replacement, missing files and different visibility/library scopes.
  This memo never evicts deliberately saved client content.
- F4: the custom scheme no longer enables CORS. Native renderer/image/font
  behavior with this change remains pending the next installed-platform run.
- F5: source tests now distinguish Node 22's accepted empty gzip member from
  Chromium/Node 24 rejection. Both still require exact decoded length and hash.
  Measured locally: Node 22.22.0 accepts unchanged bytes; Node 24.21.0 and
  Electron's Node 24.22.3 reject. No universal single-member claim remains.
- A separate generated-reader probe found a pre-existing standalone bundle bug:
  unused Next CommonJS imports referenced `process` before mounting. Two initial
  probe attempts are retained (the second added diagnostics and identified the
  cause). The builder now elides only unused `next/link` and `next/navigation`
  imports and rejects any Next implementation remaining in its output. It adds
  no Node/process globals. Desktop and Android reader builds pass. A Chromium
  probe with simulated IPC passes initial-id, same-document id-switch and
  invalid-id routing; this is explicitly not native storage evidence.
- Source checks: desktop 47/47; pack routes/inventories 22/22; web 210/210;
  core consumers' TypeScript checks and the Next build pass. Synthetic browser
  walk 10 passes 28/28, teardown complete, 517 local fixture requests, zero
  non-loopback connections. The new native UI handoff assertions await native
  execution; previous local evidence retains its original source hashes.
- Private published-sample browser walk 10 passes 27/27: both packs, 60 verified
  files, 8,314,958 logical bytes; cold reopen makes zero fixture requests, and
  all 599 fixture requests stay on loopback. All 98 original slides were checked.
  Only sanitized counts/hashes enter Git; draft content, exports and captures
  remain private. The owner retains the earlier private source/evidence cohort.

All fixes are candidate-only. No offline product publication approval exists.
The separate owned-lesson/deck follow-up, release-owner size/guide answers and
interactive/native gaps remain as previously recorded. waiting_for_user: none.

### Android build-lock continuation — 30 November 2026

- The release owner's measured root-lock reconciliation also changed Hiraia
  importers and peer graphs; it was rejected as out of scope, without asking
  Luis to approve that broader change. Root lock stays `561eb926…ff45`.
- The owner approved a seeded, separate six-package Tala mini-workspace lock.
  [Android build-workspace proof](ANDROID-BUILD-WORKSPACE.md) records exact
  scope, all mobile-only resolution changes, unchanged web/server/core closure,
  clean frozen install and successful reader/Hermes exports outside the repo.
  This dependency route is not active in the deploy kit yet; the owner must
  review and implement its source-bound projection before building/signing.
- Native preview offline-3 (`46284630824`, source `b032bda97`) ended in failure
  at 16:47:37 UTC on 29 November. All source gates, Windows Python fixtures and
  13 existing packaged-app checks passed on every target. Windows passed the
  initial native OS-protection check, then failed an unlabelled saved-state
  assertion. Both Macs failed the harness's lexical profile-path comparison.
  The report omitted actual/expected values and stack; a separate harness fix
  is being prepared. No complete set, native offline completion or publication
  is claimed. Failed attempts remain retained; no unchanged retry is requested.

### Offline-4 harness candidate — 30 November 2026

The three failed preview attempts are distinct and retained: offline-1 lost the
annotated tag in checkout; offline-2 exposed POSIX-only publisher fixtures and
the missing global `require` in main evaluation; offline-3 passed those fixes
and all 13 existing packaged checks, then stopped in offline harness assertions.
There is no complete native offline set yet.

The Windows selector incorrectly counted the three material cards **and** the
batch status badge inside the same section. A Chromium regression fixture
measures four aggregate saved badges versus the three settled card states. The
test now scopes to the cards, waits for their state, follows the separate local
reader window, and records both windows. Library navigation uses the actual
native handoff instead of navigating the online page into the local scheme.

The Mac `/var` versus `/private/var` explanation is still a hypothesis: old
reports retained neither actual/expected paths nor stack. The revised preflight
records both raw and canonical paths, then requires the exact same directory
inside its owned temporary tree, matching runner ownership and a test-created
regular-file marker. A replaced/sibling/unrelated profile, missing/wrong marker
or profile symlink fails. It never sets the packaged app's path or enables test
storage in application code. Five unit controls pass, including a canonical
parent alias and redacted assertion details. Native Mac confirmation is pending.

Failures now retain bounded stack, operator, actual/expected values and separate
synthetic-window screenshots. In-run passwords, emails and marker values are
redacted. Desktop source tests: 52/52 on Linux; syntax check passes. These are
harness/regression results, not Windows/Mac offline coverage. The runtime,
workflow, source gate, root lock, package manifests and security settings are
unchanged by this follow-up. The next native tag remains with the release owner.

### Offline-4 results and offline-5 corrections — 30 November 2026

Native run [46287250577](https://github.com/helloluis/hiraia/actions/runs/46287250577)
at c14207a98 failed; its complete set was withheld. The canonical profile proof
now passes on all three platforms, confirming the Mac `/var` alias explanation.
Windows DPAPI and both Mac secure-storage checks pass without substituting a
test protector. All three save/open Science and verify its original synthetic
PDF/PPTX exports. Apple silicon also saves Mathematics, reconciles encrypted
files/dedup, restarts with all DNS denied before opening saved content, and
reads/exports Science plans and guides offline. Its slides are read/presented
but the subsequent export click fails. Intel and Windows stop at the hosted
Mathematics cards' saved-state assertion. No native full-parity claim is made.

The owner-provided diagnostics manifest is
`ee6dc12ff4c38405f4b0dcf9a0a00dd064e0fd26a1d9f983f3fcde970c57461f`;
the three reports and selected failure screenshots were independently read back
and verified. The Math export cards are expected to say Online only at this
point: the assertion concerns the three **viewer** cards before exports start.
There is no measured rate-limit failure, so no retry loop or timeout increase
is introduced.

Two actual-component Chromium controls reproduced distinct defects, with IPC
and delayed fullscreen completion explicitly simulated:

- The initial three inspections return Online only, but activation finds an
  existing verified local copy. No download occurs and no completion event
  arrives, leaving stale badges. After activation the component now re-inspects
  the current account's persisted files. It never assigns Saved unconditionally.
- Escape closes the presenter before its fullscreen request finishes. The old
  implementation then leaves a fullscreen stage in a closed dialog. The minimal
  shared Presenter patch leaves only its own fullscreen stage and handles late
  entry in both the completion callback and fullscreen-change event. An active
  new presentation is retained. The release owner authorized exactly
  `offline-presenter-exit-proposal.patch` (SHA-256
  `1047ee1e839136ac2bf8b79d8b1c4507b9c62ae6f4529c485a905a1890f0d1cb`)
  for local candidate testing in bridge `21b8e6d4b1ce4ff28d883c8c37320fed`;
  final shared integration remains with that owner.

`test/offline-interactions.cjs` runs six deterministic controls against the
actual React components: stale-to-saved refresh without a transfer; truthful
update/locked states; ordinary fullscreen exit; Escape before late entry;
re-entry after that exit; and an active new presentation surviving an older
request. All six pass. They are browser regression evidence, not native OS
results. The native walk now records each asset request's status, encoding,
offset, attempt count and completion, the failed badge inspections, and
fullscreen/modal/hit-target state. The cold reader walk requires the presenter
to close and leave fullscreen before exporting; it never forces a click.

Source inspection also corrected an integration assumption: uploaded files at
`/slides/mine/[uploadId]` use UploadEditor, which has no Presenter or in-app
presentation action in this source. Their existing upload/edit/export walk
remains the relevant regression. The shared presenter is used by pack slides,
DeckEditor, Lightbox and lesson presentations.

The root lock, dependency manifests, workflow, source gate, server routes,
security settings and reviewed Filipino bytes are unchanged by this correction.
The Android mini-workspace is already preserved at ced5a037e. Its existing-key
build is still with the release owner, held by the coordinator's separate
projection-output provenance correction; no new Luis permission is required
for that candidate build. Publication remains unapproved.

### Offline-5 result and settled fullscreen lifecycle — 30 November 2026

Run [46291536099](https://github.com/helloluis/hiraia/actions/runs/46291536099)
at fe7963fd8 passed all 22 Windows offline checks. Both Macs passed seven,
including cold Science plans/guides, then failed export after Science slides.
The dialog was closed while its DIV remained fullscreen. All preceding assets
returned 200. Math's persisted-state reconciliation passed on all three platforms.
The complete set stayed withheld. Diagnostics manifest
`85533bdf6d3450970019ff1ff5248559153412ed8c1b41b84f20a1317b4c331f`
and all three reports were independently read back and hash-checked.

The earlier late-entry control did not model a pending native exit. Two new
actual-component reproductions exposed the missing cases separately: ordinary
Escape closed the modal before exit completed; after fixing that, rapid Escape
still closed it before pending entry completed. The applied shared deltas are
exactly the two release-owner-authorized files:

- `offline-presenter-settled-exit-proposal.patch`, SHA-256 `d0c82fe7139d9184acc610943880133bc2bbc4450e20e13e23645c9d59ee25d3`, authorization `e5f86161b7874dc29520cf3a64b914d5`;
- `offline-presenter-pending-entry-proposal.patch`, SHA-256 `bc79befa14b5f86a065b9f871a8611f11c4e4a61109be3c6c272d3cacb769bcc`, authorization `56d4b776acf84ff5ab5d83c0621354db`.

The presenter retains its visible stage and modal until entry and exit settle.
Repeated exit input is serialized; rejection preserves usable controls for an
explicit retry. A generation prevents an older continuation closing a newer
presentation. There is no forced click, fixed sleep, additional IPC, security
change or fullscreen-setting change. If a fullscreen promise never settles,
the presentation remains visible; that is a failure to diagnose, not a pass.
Native traces now retain request/settle times, unresolved requests, DOM modality
and actual native entry/exit events. Ordinary native exit waits for actual Mac
entry; two rapid exits/reopens deliberately do not. Each exit must restore real,
unforced navigation between reader tabs before a file export is attempted.

On the applied source: nine component controls, 210 web tests, 52 desktop tests,
web type check, Next build and standalone desktop-reader build pass. Cold browser
walks pass 27/27 real-cohort and 28/28 synthetic cases; the Linux Electron feature
walk passes 14/14. These do not prove the Mac correction. The initial local test
commands found no `pnpm` executable in PATH; rerunning the same package scripts
with the installed npm/local tools passed without installing anything or changing
locks. The sanitized receipt is `evidence/offline-fullscreen-exit-20261130.json`.

Android validation source e3efe2a83811587a3c2941f274b34c23c4b6cacd was separately
built by the owner with the existing demo key. APK SHA-256
`05b2447a79a959b1022d1fa02b6e29374cc039473c9af4619a79ecb73fa27b11`,
23,232,971 bytes, and its source-bound build receipt were independently read back.
All eight packaged reader assets match the owner's measured hashes. No newer
Presenter is substituted into that APK. A separate disposable module test branch
will add real pointer/key input and system file-picker verification; its current
JS-click harness does not meet those criteria. The owner retains all build/sign/
AVD execution, and the full signed-app runtime result remains open. Publication
of any offline candidate still needs one specific approval after verification.


### Offline-6 failure and observed-state replacement — 30 November 2026

Native run 46296144572 at a46982e9 failed on all three platforms, complete-set
skipped. Intel's ordinary exit succeeded, but the first rapid cycle requested
entry during the prior native Space transition. Its next exit promise never
settled (10,885 ms observed); DOM remained DIV fullscreen with the dialog modal.
Arm64 failed the ordinary lesson presentation in the earlier feature walk.
Windows passed both decks' ordinary and rapid presentation cases, then failed
slides-update resume with `no_pending_material` after restart. Its cold old-copy
read had passed. This does not prove that retained private files were deleted.
The old d0c82fe7/bc79befa patches are preserved as attempts and are NOT accepted
for integration as they stood. Diagnostic manifest 8f9abde2 and eight selected
reports/logs/images were independently read back and hashed.

The shared replacement is exactly two reviewed patches on a46982e9:

- `offline-presenter-observed-state-proposal.patch`, SHA-256 `650853e6bfb9a8b8bb95c365a97711b603ec9b7d02700b31ba5e633fc61650a3`, authorization `5516403b0cb54b7395b44b8e2d9e0a2e`;
- `offline-presenter-entry-recovery-proposal.patch`, SHA-256 `37d32183ec339b3ba37c05b351f94ab91e42e600eb5b93b5b827b55e66acaa07`, authorization `f77d53e26bf748dfa4b9085471099992`.

Actual fullscreenchange is authoritative even if an entry/exit promise remains
pending. After three seconds, a still-fullscreen stage remains visible and input
returns for explicit retry; outside fullscreen, a stalled entry can close. Late
entry after that close restores the visible modal before one exit request. Exit
notification is emitted once per presentation generation. A newer presentation
is not closed by stale callbacks. Fourteen actual-component controls pass, with
simulated fullscreen explicitly distinguished from native behavior. The new
never-entered control failed against the first observed-state proposal before
the authorized follow-on fixed it.

The desktop's Mac-only policy sets `disableHtmlFullscreenWindowResize` and owns
simple fullscreen only for trusted HTML presentations that were not already
native/simple fullscreen. It releases only that owned mode. No new IPC/origin or
permission exists. Tests leave Windows/Linux at their previous defaults and
cover pre-existing teacher fullscreen ownership. Native previews must prove real
display coverage, actual ordinary/rapid transitions and the pre-existing native
fullscreen case. The feature walk now also records traces. `showModal` observation
makes a late modal restoration visible in the evidence; it never changes input.
Electron documentation: https://www.electronjs.org/docs/latest/api/structures/web-preferences
and https://www.electronjs.org/docs/latest/api/base-window .

Windows is a separate finding: a deterministic actual-vault/store reproducer
gets `no_pending_material` in the temporary public scope during verification,
then recovers the unchanged private job. The runtime now waits for the bounded
account decision before material reads, publishes completion and cancels older
checks. Another negative control reproduced logout during the initial async disk
lock: capturing the epoch before that await prevents an old request adopting the
newer logout epoch. Ten vault/runtime tests include delayed decisions, timeout,
throwing/unavailable storage, overlap and logout. These are test OS-protector
fixtures, not Keychain/DPAPI evidence. Native reports now capture account-ready
booleans, retained-job bytes/state and auth-request timing at all three resume
checkpoints, without credentials or account identities. The old Windows run is
not reclassified as a proven cause or a pass.

Local validation: 63 desktop Node tests, 19 desktop Python tests, 210 web tests,
web type-check, Next build and standalone reader build pass. Linux Electron shell
10/10 and feature walk 14/14 pass. Cold browser walks pass 27 real-cohort and 28
synthetic checks with zero non-loopback connections. The expected injected
unavailable-storage browser error remains explicitly recorded. New Windows/Mac
results are pending; no complete set or publication claim follows. Root lock,
common gate, Filipino strings, workflow and all Android source remain unchanged.

The separate Android real-input branch preserves 475f6763 and its unchanged test
APK, built by the owner with the existing debug key. Attempt 1 refused a stale
emulator mobile-data setting before any phase. Attempt 2 passed only session
setup; a SystemUI ANR intercepted the first actual tap, and default formatted
instrumentation output exposed a host parsing defect. Host-only 53ffe3842 adds
raw output, exact failed-report retention and focus observations; its transition
follow-on has its own review. No Kotlin/runtime/reader rebuild is involved. The
owner/coordinator retain execution of one new run after readiness, and whole-app
acceptance stays open. Those changes are kept off this desktop product branch.

### Offline-7 test setup failure and the next preview

The owner tagged `f7434b722` as `tala-desktop-preview-offline-7`, run
`46302984082`. Windows failed at `npm test`, before any native packaged check:
the new actual-runtime vault case required `src/offline/generated/contracts.cjs`
before `build-offline.cjs` had generated it. The other vault cases did not require
those contracts. A previously built local tree hid this setup defect; it does not
invalidate or establish any native presenter/resume result. The owner's final
remaining-platform results are retained separately when received.

The correction moves that same actual-runtime case, unchanged, into
`test/postbuild/offline-runtime.test.cjs`. The native build entrypoint now requires
it immediately after the real reader/contracts build and before writing build
metadata or loading electron-builder. Missing contracts or a failed test abort
packaging. No test is conditionally skipped or supplied with a substitute
validator. The nine earlier vault cases remain in the pre-build suite and share
the same synthetic OS-protector fixture with the moved case.

Two executable entrypoint controls require this ordering and prove that a failed
runtime test prevents packager loading and metadata writes. Handoff verification
also starts with the whole generated directory absent, runs the pre-build suite,
checks that contracts are still absent, builds the actual reader/contracts, then
runs the moved test. This is local source/test evidence only. Workflow, package,
locks, app runtime, shared Presenter and Android remain unchanged from f743.
New native acceptance still requires the next reviewed preview; no new release
or publication is claimed.

### Offline-8 results and the macOS observation correction

Release-owner results for run `46304473485`, source `6b0395fe1`: Windows
passed shell 10/10 and the offline walk 22/22. All three interrupted updates
resumed at byte 65536 with the previous copy retained after cold restart. Both
decks passed ordinary exit and two rapid reopens with usable controls. This is
native Windows evidence for the account-verification fix; it does not establish
macOS behavior.

Both Macs stopped in the shell fullscreen check, before the offline walk.
The test chose a legacy native-Space event wait because it inferred the mode
from `getLastWebPreferences().disableHtmlFullscreenWindowResize`. The error
identifies that branch; the preference readback is not an observation of the
window mode. The screenshots are consistent with simple fullscreen, but do not
establish a Mac pass. All earlier attempts remain recorded.

The test now observes `isSimpleFullScreen`, `isFullScreen`, the actual display
bounds and the DOM fullscreen element, under a bounded deadline. Normal HTML
presentation must be in current-desktop simple fullscreen and cover the whole
display; a large ordinary window is refused. The separate teacher-owned native
fullscreen control explicitly selects that expected mode and checks that HTML
exit leaves it intact. Missing/ambiguous windows, incomplete bounds, absent DOM
fullscreen, a wrong mode and stalled observations refuse. No preference readback
or native entry event is used to select the mode.

The shell walk now records the same observation-only fullscreen traces as the
feature and offline walks, including display bounds, plus full failure details.
It saves traces before relaunch and on failure, and checks that ordinary exit
restores both mode flags. The focused fixture controls exercise the actual
serialized observer with fake windows; they are not native Mac evidence. App
runtime, Presenter, Android, workflow, packages and locks are unchanged. Both
Macs still require the subsequent reviewed native shell, feature and offline
walks before integration or any publication decision.

### Offline-9 results and teacher-owned native fullscreen

Run `46306758180` at `d7d2f4316` passed Windows offline 22/22. Both Macs
passed real current-desktop simple fullscreen: DOM entry, full display bounds,
and exit restoring the ordinary window. The next teacher-native control failed;
neither Mac reached the feature or offline walk.

The retained renderer traces identify **entry**, not exit, as the failure.
After teacher-native `enter-full-screen`, `requestFullscreen#3` remained pending
for 14,322 ms on arm64 and 14,108 ms on Intel. Neither renderer recorded a
resolution or DOM fullscreen change, and neither called `exitFullscreen` in
that cycle. The native HTML-entry notification alone did not establish DOM
entry. This corrects the initial release-owner reading; the failed attempt is
retained unchanged.

The narrow follow-on extends both existing permission handlers with the same
denial: only `fullscreen`, only darwin, only a trusted online/local window,
and only native fullscreen true with simple fullscreen false. It neither grants
permissions nor changes a teacher's window mode. All prior origin checks and
permission allowlists remain intact. Shared Presenter was byte-identical. The
expectation that denial would reach its rejected-request fallback was disproved
by offline-10 below; the simulated rejection control was not native evidence.

The shell now requires rejection of that redundant HTML entry and preservation
of teacher-native mode. The feature walk separately exercises the **real
Presenter**, labelled "dialog fallback inside teacher-owned native fullscreen":
navigation, Escape, hit-tested controls and actual reopen, native-to-normal
transition while presenting, then genuine DOM plus simple fullscreen on the
next normal activation. Operator native transitions wait for the recorded
completion event and actual mode/bounds; progress and renderer/native traces
are retained on failure. A fallback is never counted as DOM-fullscreen success.
Normal-window display-coverage checks remain strict.

Focused controls execute the actual two permission registrations and verify
unchanged Windows/Linux, normal/simple Mac, origin and other-permission paths.
The actual React component and new native-walk helper also run with explicitly
simulated window/permission boundaries in Chromium. Those controls and the
Linux shell are source verification only. Both Mac native shell/feature/offline
walks and a fresh Windows pass remain required; no publication is authorized.

### Offline-10 results and cached presentation mode

Run `46310102874` at `156963eb0` again passed Windows offline 22/22.
Both Macs passed ordinary DOM plus simple fullscreen with full display coverage
and restoration. In teacher-owned native fullscreen, denial left the HTML entry
promise pending for 14,264 ms on arm64 and 14,173 ms on Intel. Neither Mac reached
the feature or offline walk. These failed attempts and the original source are
retained.

A separate real Electron 45.5 Linux investigation used the unchanged Presenter
and real clicks/keys. The pending presentation stayed visible and navigable,
but Escape closed it only after its 3,000 ms recovery timer. Later requests in
that document remained pending without another permission callback, even after
permission was restored. A fresh document with the same allowed handler entered
and exited real DOM fullscreen. This is Linux mechanism evidence, not proof of
macOS native-Space behavior; recovery after denial is not the accepted solution.

The reviewed follow-on avoids the request. Main publishes a read-only cached
choice to the trusted main-frame preload. Presenter reads it synchronously in
`start()`; true uses the existing no-API dialog branch and immediately settles
entry. There is no IPC wait during activation, no later fullscreen request when
the window mode changes, and no new window-control capability. The browser path
is unchanged when the API is absent. Before the initial Mac snapshot arrives,
the cache conservatively chooses a visible dialog. Revision checks prevent an
older snapshot from replacing a newer event.

Teacher-native mode is tracked separately from HTML-initiated fullscreen and
simple fullscreen. A teacher-native leave keeps the cached dialog choice until
the completed native leave event, rather than unlocking HTML entry on an early
resize. The permission denial remains a defensive boundary; the legitimate
Presenter does not intentionally call that denied path. No permission, origin,
sandbox, Node or context-isolation setting was relaxed.

The exact shared patch `c8e8ef63` was accepted for source integration by the
coordinator (`b8422def` decision) alongside the desktop v2 proposal. Local checks
cover the cache, sender boundary, ownership and stale delivery. The actual
Presenter controls also exercise the native-test helper with explicitly modeled
window state and pending denial. A real Linux Electron probe supplies a modeled
Mac cache value through the actual preload: it records zero fullscreen requests,
working navigation, immediate Escape/Stop, and genuine DOM fullscreen on the
next ordinary activation in the same document. That modeled value does not prove
Mac event delivery or native transitions.

The next native walk must verify the actual cache and teacher-native display
coverage on both Macs, zero request calls, modal viewport coverage, real keyboard
and button input, immediate exits, preserved teacher mode and subsequent genuine
DOM plus simple fullscreen. It then runs the feature and complete offline walks;
Windows must remain green. Source tests and Linux evidence do not close those
native gates. No new publication is authorized.

### Native-helper follow-up before offline-12

The release owner preserved `4119dbe96` on the candidate branch, with no tag.
Review found that its second-cycle Stop click could target controls hidden by
the Presenter's existing 2,800 ms inactivity timer. Native Space transitions
can outlast that timer; Playwright's hit-target check does not reveal the button.

The helper now makes one real mouse move over the visible stage, waits for the
Stop button's computed pointer events, opacity and actual hit target, then uses
an ordinary click. Readiness is bounded separately; close latency starts with
the click, and the existing 1,500 ms close limit is unchanged. It never forces
input, changes a control's DOM/style, or modifies the Presenter timer.

The actual-component fixture serves the Presenter's utility CSS generated by
the already-declared Tailwind toolchain. It waits for natural inactivity to
produce `pointer-events: none`, zero opacity and a failed button hit test.
The exact old helper then fails at the blocked click; the corrected helper
reveals the controls and completes all 15 controls. These are browser controls
with modeled native-window state, not native Mac acceptance. Product runtime,
shared Presenter, permissions, locks and workflows are byte-identical to
`4119dbe96`; the next native run remains the release owner's decision.
