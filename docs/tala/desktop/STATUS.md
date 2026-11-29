# Tala desktop — active implementation, not a release

Owner: b11-002:648960f2-bdb0-446e-b241-210032e302ff (original Codex account,
Astra 6.0). Release/integration: b11-dev:12af59a8-bcb2-4b40-af9b-da62a716244d.
Delivery thread: ddb4d22d-ceed-4509-a864-0d4dfd12f047.

Current cleanup status: **closed by retention**, Luis `rq_df5s6vtq`, 29 November
2026 16:32 Asia/Manila. Keep the existing synthetic accounts and test records;
do not delete them or ask the deletion question again. The earlier incident and
withdrawn local-only claims remain in the dated history below.

## Takeover and authorization, 28 November 2026

Luis requested online Windows/Mac parity and automated installer builds at 16:45 Manila,
selected unsigned Electron at 16:49, and assigned Astra 6.0 at 16:59. No signing purchase,
new service, production deployment or publication has been authorized. Implementation,
builds and tests are authorized. The release owner will ask once about a concrete candidate.

Predecessor b11-002:b50662a3 stopped writing, had no children, processes, builds, commits or
pending permissions. Explicit bridge ACK: af9e245844c34d74aff6cdd4956666bd.
Handoff outside the repo: `/home/debian/code/tala-wt/desktop-handoff/HANDOFF.md`,
SHA256 `8b3db7255e1e55021e485e066db46fdaacb67485e1f93c3ef3adef9357cd8200`.
Same clean worktree resumed: `/home/debian/code/tala-wt/desktop`, `tala-v1-desktop`,
base `4736715b5d94d1f886f8e701c7f7d45447399330` (live demo.20).
Unrelated main-checkout `finetuning/eval/cpu-weekend/` was preserved.

Release owner agreed scope via bridge 6cfa6d968bc54e599c7c875f804ee717,
be725678e9cd4f43ad494484375cd879 and 30ee0b255b2c438e816592db5aa58376:
new package, these docs, one new workflow, and one workspace exclusion line only.
Root lockfile remains identical, before/after SHA256:
`561eb926163ec08bcd719ec14cd98c01d6be5caaa890d3293022fd1dcb92ff45`.
`CI=true npx --yes pnpm@9.15.9 install --frozen-lockfile --filter '@hiraia/tala-web...'`
passed, exit 0. No source changes to web/server/Android or their release workflows.
This checkout is sparse (the relevant web/core/server source is present); the release
owner will repeat the install in their integration checkout before pushing.

## Initial checkpoint (superseded by dated results below)

- Policy tests and complete-set collection failure tests: 3 passing.
- Electron 45.5.0 on Linux x64, real sandbox enabled (`chromiumSandbox: true`):
  8 synthetic integration checks pass. These cover Node isolation, hostile navigation,
  same-origin child windows, external-link confirmation, denied permissions, print iframe,
  keyboard input, persistent secure cookies after relaunch, and network failure/retry.
  This is shell evidence, **not** live feature parity or native Windows/macOS evidence.
- First Linux test launch: missing xauth. Private Xvfb then revealed missing GTK 3.
  Installed Debian libgtk-3-0 and xauth; tests now pass with sandbox enabled.
- First Windows cross-build: produced an unpacked Windows executable, then stopped at
  NSIS with `spawn wine ENOENT`. No installer claimed. Do not repeat without a changed
  prerequisite. Native Windows CI is the next build route.
- No native builds or CI run completed at this checkpoint. No installer preview links yet.

## Current verification matrix — 28 November 2026

Candidate source: `c8d99c04851ea824877975e7f8503974d3382886`. All three native
jobs and complete-set passed in preview-3g and production-check-1. These are
GitHub-hosted native OS checks, not Wine or interactive consumer-machine checks.
[Candidate links and file verification](CANDIDATE.md) distinguish the two build sets.

| Check | Windows x64 | Mac arm64 | Mac x64 |
|---|---|---|---|
| Installer, launch, relaunch, uninstall/removal | Passed | Passed; ad-hoc signature verified | Passed; ad-hoc signature verified |
| Shell isolation/navigation/network recovery | 10/10 passed | 10/10 passed | 10/10 passed |
| Actual local-server feature walk and teardown | 14/14; completed | 14/14; completed | 14/14; completed |
| Registration/login/logout and persistent session | Passed | Passed | Passed |
| EN/FIL, timetable, Saturday/Sunday persistence | Passed | Passed | Passed |
| Materials controls and missing-provider error without content loss | Passed | Passed | Passed |
| Real Content-section AI rewrite and sync | Passed, bounded production | Passed, bounded production | Passed, bounded production |
| Real slide generation, application, editing and presenting | Passed, bounded production | Passed, bounded production | Passed, bounded production |
| Multigrade combination/editing/presenting | Passed; missing grade slides use placeholders | Same | Same |
| PPTX upload/edit/export; PDF/DOCX saved bytes | Passed; archives inspected | Passed; archives inspected | Passed; archives inspected |
| Resize, keyboard and fullscreen | Passed | Passed | Passed |
| Complete pipeline and missing-platform withholding | Passed | Passed | Deliberate failure withholds complete set |
| Native Save/print dialog, external browser, Office opening, accessibility | Unverified manually | Unverified manually | Unverified manually |
| Consumer SmartScreen/Gatekeeper warning and installation UX | Unverified manually | Unverified manually | Unverified manually |

The local walk bypasses the Save dialog to inspect downloaded bytes and uses
printToPDF, not a physical printer. The file chooser is observed through Playwright.
External-link confirmation is tested with mocked native dialog/browser calls.
Multigrade assembly and real generated-deck tests are separate; a real generated
multigrade deck and successful Materials AI rewrite have not been exercised.
These limitations prevent a claim of exhaustive feature parity.

## Remaining work and ownership

- No interactive Windows/Mac machine was provided. Consumer installation/warnings,
  native Save/print dialogs, actual external-browser handoff, Office opening and
  screen-reader/manual accessibility require that access. The shared self-hosted
  Mac runner remains off-limits; hosted native CI evidence is recorded separately.
- All three native builds, isolated feature walks, bounded production AI checks,
  cleanup audit, controlled missing-platform run and actual-artifact local rollback are
  complete. Both complete archives and all six installer bytes/hashes are verified.
- Publication storage, stable latest and the download-page integration remain a
  release-owner proposal. The reviewed workflow builds on release tags after integration;
  it creates three-day artifacts only. No production release or latest pointer changed.
  The release owner asks Luis once about the concrete publication candidate.
- English download keys and component/parser proposals are ready under this directory;
  Filipino wording and tala-web integration belong to the release owner and their lane.
- Camera/microphone/location/notification/device permissions are denied. Camera-based
  QR enrollment needs a scoped permission implementation/test if enabled for this site.
- Google sign-in is disabled in the live configuration; enabling it later requires a
  system-browser OAuth flow. Current email/password auth is covered.
- Native menus/recovery use English; website EN/FIL remains the existing UI.
- The old five-account cleanup question is closed by Luis's retention decision
  `rq_df5s6vtq`. The owner real-AI fixture is consumed; do not replay it.

At the initial checkpoint no waiting_for_user decision was pending. Native CI dispatch is owned by the
release owner after source review; this is coordination, not a request to repeat Luis's
Electron/unsigned decision.

## Preview-1 result, 09:23 UTC

Source `dbb27f4f0f67c50b88788d3708f0544f370d9091`, tag `tala-desktop-preview-1`.
Run: https://github.com/helloluis/hiraia/actions/runs/46130068906 .

- Windows x64: NSIS build, silent install, all 8 packaged shell checks, relaunch,
  uninstall and artifact upload **passed** on windows-2022.
- Mac arm64: DMG build, mount/copy, strict ad-hoc signature check, all 8 packaged
  shell checks, relaunch, removal and artifact upload **passed** on macos-15.
- Mac Intel: DMG build, CRC/mount/copy and strict ad-hoc signature check passed.
  The test incorrectly searched lipo output for `x64` instead of `x86_64`; it stopped
  before Electron launch. No Intel artifact was uploaded. Corrected in preview-2.
- Complete-set job skipped, as required. No current release or production pointer changed.
- Release owner's independent host-folder-set gate passed: core 326 tests,
  server 376 plus 1 skipped, web 182, type checks and Next build. Their correction:
  production is sparse and does not see the desktop package; the exclusion protects
  full checkouts. A separate pre-existing tala-mobile lock mismatch prevents a clean
  full-repository frozen install at demo.20; it is not introduced by this task.

## Local feature-test routing investigation — evidence withdrawn

An uncommitted local feature walk initially appeared to pass registration/language/session
checks. A seeded local account then could not log in from Electron although direct API
login succeeded. Instrumentation found no intercepted API calls. The walk was stopped;
**its local-only/auth parity claims are withdrawn** until routing is proven fail-closed.
The release owner was asked in bridge e8b2e85d21714134a6bea3e58f981034 to inspect whether
synthetic `desktop.*@example.com` / `Synthetic Desktop Teacher` registrations accidentally
reached production. No real teacher data or AI generation was touched. Do not rerun that
walk against the production hostname; use a separate local HTTPS origin and verify a unique
local health marker and local DB account before any writes. Any corrective cleanup belongs
to the release owner. The script is not part of preview-2 or CI.

Preview-2 also preserves/intersects the site's CSP instead of overwriting it and validates
the immediate download URL as well as the redirect chain. Publication helper tests cover
failed read-back, stale-pointer detection and complete-set rollback with synthetic bytes.
The publication/download-section files remain **proposals**, with no host/web edits.

## Confirmed test incident and replacement isolation, 09:32 UTC

Release owner bridge 1326ae4c5ede4715861978b4c5237e05 confirmed five synthetic accounts
were created on production between 09:18 and 09:24 UTC. Footprint: five users, five
initial profile records and one open session; no plans, AI jobs/calls, uploads, slides
or changes to real teachers. The predecessor and native CI did not create them.
The local walk was stopped, its evidence withdrawn, and Luis informed in the task thread.
At this checkpoint, production cleanup belonged solely to release owner 12af59a8 and
awaited the single specific decision (backup + delete exactly those five synthetic
accounts, or leave them). Luis later chose retention in `rq_df5s6vtq`; no deletion
has been performed by this implementation lane.

The first preview-2 bundle at `58138574a` was **held, never tagged**, pending a safe fixture.
The replacement test does not use `app.context().route` at all:

- A real ephemeral HTTPS fixture runs on 127.0.0.1. Its key is deleted at test end.
- Before Electron's first load, `--host-resolver-rules` maps tala.hiraia.org to that local
  fixture port, all other hostnames to NOTFOUND; `--no-proxy-server` prevents proxy bypass.
- Only the generated certificate's SPKI is pinned for that process. No system trust store,
  global TLS bypass, sandbox or webSecurity change.
- Every launch must fetch the local fixture's unique nonce. Requests are counted by the
  server. A production-API-path POST is deliberately refused with 403 by that local server,
  and another production hostname cannot resolve. No credentials are submitted.
- The full-startup Chromium net logs are checked for TCP_CONNECT_ATTEMPT destinations;
  all must be loopback. Successful Linux run: 11 fixture requests, zero non-loopback TCP
  connections, 10 checks passed. Receipt: `evidence/isolation-linux-x64.json`.
- Complete-set collection now requires this isolation evidence from each native platform.
  Preview-1's native shell evidence is provisional until rerun under the proven boundary.

The source feature walk has separately moved to an actual 127.0.0.1 HTTPS origin, with
unique local build ID, environment=local, and temporary SQLite checks before registration.
It is not part of the replacement preview yet. No further production-origin feature walks.

## Preview-2 accepted; local feature walk, 09:46 UTC

Release owner accepted the replacement isolation review and tagged `c6be9cde6`:

- Normal run: https://github.com/helloluis/hiraia/actions/runs/46131252524
- Deliberate Intel failure: https://github.com/helloluis/hiraia/actions/runs/46131283828

Await the owner's native result/export. No independent retry, tag or publication.

The replacement local source walk now passes **14 checks** with the unchanged demo.20
web/server. Receipt: `evidence/features-linux-x64.json`. It verifies local DB registration,
sign-in/out, relaunch/session continuity, EN/FIL, Materials failure with preserved inputs,
Saturday/Sunday schedule persistence, multigrade combining and an editable session note,
actual session presentation and keyboard navigation, DOCX ZIP contents, PDF rendering,
and synthetic PPTX upload/edit/download with saved text in the resulting archive. The
session presenter honestly uses the app's placeholders where grade slides are absent;
this does not demonstrate AI-generated slides. Native dialogs are not automated: the
test sets the download destination and uses `printToPDF`, and does not open Office.

The feature-walk candidate uses the already proven DNS/SPKI boundary for installed apps,
builds the original web source on each hosted runner, and requires its native receipts
before a complete set can be collected. The server refuses inherited model/storage
settings and live Next environment files. Synthetic upload bytes stay in its temporary
SQLite database. Nothing adds a backend to the downloadable app. Native execution of
these feature checks remains unverified until the release owner's next reviewed tag.

### Cleanup decision — closed by retention, 29 November 2026

Decision owner: Luis. Operation owner: release agent
`b11-dev:12af59a8-bcb2-4b40-af9b-da62a716244d`. The release owner asked once in thread
`ddb4d22d-ceed-4509-a864-0d4dfd12f047`.
Exact question: **“Delete the 5 synthetic desktop-test accounts from production (5
accounts, 5 records, 1 open session; a scoped delete after a verified backup), or leave
them in place?”** The original question is preserved in the release ledger commit
`fcd02f14f`, entry “incident — the desktop task's local test wrote to production”.

Luis answered on 29 November 2026 at 16:32 Asia/Manila, `rq_df5s6vtq`, verbatim:

> You can just keep the test accounts there, we don't need to delete them.

The question is closed: retain the five accidental registrations and their existing
test records, together with the earlier synthetic test accounts. Do not delete them
or ask the question again. The three production-check-1 accounts already self-deleted
as designed and must not be recreated. This records a decision only: no production
mutation, deployment or retention-policy change, and no real teacher account change.
Authoritative ledger: `docs/tala/teacher-portal/STATUS.md` on `tala-v1-filipino`,
commit `b8e54f9e4`; owner bridge `6235e007fc6144e6ba970acdb898fa45`.

## Mac preview-2 wait; preview-3 held

Public GitHub job metadata and release-owner bridge c779b10ad1d04c919aa42e2a1e3be09e
agree: Windows passed the isolated shell checks in both runs. The deliberate failure
stopped the Intel job in the failure run as designed. Both normal Mac jobs and the
failure run's arm64 job remain inside the packaged test step. GitHub's log endpoint
answers 404 until they finish; the 35-minute job limit is around 10:11–10:12 UTC.
No complete set is available. The release owner is collecting the final logs/evidence.

`a9ba7c090` (the 14-check feature walk) was reviewed but **not tagged**. Hold request:
cb8ace1a31014d378f4a75695a4bb7f2. Do not dispatch it unchanged while the common Mac
shell wait is unexplained. Keychain access for encrypted cookies is a hypothesis only.
Electron's upstream [test change](https://releases.electronjs.org/pr/53790) documents
the same class of unsigned-app test wait, but these run logs must establish where it
stopped before selecting a remedy. App security settings remain unchanged.

Next-test diagnostics add a deadline around every check, progress receipts, bounded
Electron shutdown and a failure screenshot only on an ephemeral GitHub-hosted Mac.
Only the Electron subprocess started by the test may be killed. Source Linux shell
checks pass with that harness. The Mac minimum OS declaration is corrected from 12
to 13, following [Electron 44's removal of macOS 12](https://www.electronjs.org/blog/electron-44-0).
No older-OS support is claimed from the previous metadata.

## Mac final diagnosis and replacement candidate, 28 November

Release-owner bridge `34cd72b1b1e24005861682ada8305622` supplied the final logs.
Normal preview-2's two Mac jobs and failure-2's arm64 job were cancelled at the
35-minute limit (10:11:43–10:12:07 UTC). DMG verification, mount/copy, strict ad-hoc
signature and architecture checks passed. All three stopped after the sixth shell
PASS line, inside check seven: print iframe, keyboard, fullscreen and resize.
The cookie/relaunch check never began. **The earlier Keychain hypothesis is withdrawn.**
No mock Keychain or shipping security change was made. Windows passed in both runs;
complete-set was skipped and no artifacts were promoted.

Check seven creates a print iframe but never invokes a print dialog. Its fullscreen
exit immediately followed DOM fullscreen entry. Electron documents macOS fullscreen
transitions as [asynchronous](https://www.electronjs.org/docs/latest/api/browser-window#winsetfullscreenflag):
the native entry/exit events must precede dependent actions. The replacement waits for
`enter-full-screen` before exit and `leave-full-screen` before resize on macOS. Other
platform checks remain in place; resulting window bounds are now also asserted.
Every substep is logged before execution, bounded, and recorded with native/HTML window
events. A failure retains partial progress and an ephemeral runner screenshot.

Linux source shell checks pass 10/10 with the new substeps. The bounded local feature
harness also passed its 14 checks on Linux. This is a candidate fix for the native Mac
stall, **not yet a confirmed Mac result**. A replacement reviewed preview-3 range is
required; the earlier `a9ba7c090` range must not be tagged on its own.

## Explicit synthetic-test approval — rq_czqd79ie

Luis, 28 November 2026 17:55 Asia/Manila, thread
`ddb4d22d-ceed-4509-a864-0d4dfd12f047`, complete message:

> Yeah of course I'm allowing the synthetics

Approval covers synthetic Tala accounts and data for desktop verification, including
bounded intentional production testing where needed. No general synthetic-data permission
gate remains and this permission must not be asked again. Prefer existing identified
synthetics where accessible; never use/edit real teacher accounts, lessons or files, and
never copy their production records into fixtures. Exact IDs/files must be inventoried
before cleanup. This was not blanket deletion authority: the five-account cleanup was
a separate decision. Luis later resolved it by retention in `rq_df5s6vtq`, as recorded above.

The accidental five production registrations/profiles and one session remain an incident;
their withdrawn local-only results stay withdrawn. Isolated CI continues fail-closed.
Any intentional production checks must be separately labelled with their synthetic identities
and bounded operations. This approval does not release the held Mac run, weaken sandbox or
network protections, grant publication approval, or turn unperformed checks into passes.

## Replacement preview-3 and bounded production candidate

Release-owner bridge `49bf6c7a94804bdeaab880bc97e5d536` reviewed the replacement bundle
(25,230 bytes, SHA256 `ef87f534b4bbe44a959ce4393bc744b6e318905660bf23e38d21b046ec3f1c28`)
and pushed `tala-desktop-preview-3` at `0a1b394711d6e20018230faa0f2845c67e1ba538`.
Run: https://github.com/helloluis/hiraia/actions/runs/46134794220 . Native results pending.
This is a normal isolated run; it contains no production-test invocation.

The separate production design was accepted in principle in bridge
`46cb8899c51e4bdfa6a642546a2dd28b`. Its implementation is now a review candidate in
`PRODUCTION-VERIFICATION.md` and `test/production-*.cjs` / `production-seed.mts`.
It remains unexecuted against production. An owner-reviewed dedicated tag is required
after all three native local checks pass. Existing synthetic credentials never enter CI.
The retained-account owner mode creates one new labelled lesson and rewrites Content
once; native mode creates one bounded cohort account, also generates one new deck,
then self-deletes in finally. No upload, existing-record edit or production host action.

Offline verification: seven Node tests pass, including adversarial request-guard cases,
write/AI caps, reserved self-deletion, owner-account protection, production-tag gating
and complete-set rejection on missing/uncertain production cleanup evidence. The seed's
ten new records validate against the unchanged Tala schema/sync engine without any
network call. Two publisher tests pass, including real loopback HTTPS read-back,
controlled HTTP 503 preservation and whole-set rollback with synthetic bytes. These
results do not claim real-AI success, a native production walk, or published installers.

## Preview-3 stopped at the native web build; owner-supplied fix

Release-owner bridge `00fc7f40458f4127b9bdd847cb2f2f4b`: all three native jobs failed
at the unchanged web build, before packaging or shell tests. `Prose.tsx` and `prose.ts`
in the web library feature collide during extensionless resolution on case-insensitive
filesystems. Linux production/build checks did not expose the defect. Complete-set
was skipped. The Mac fullscreen candidate and native feature walk remain unexercised.

The release owner supplied and explicitly authorized cherry-picking `ee9d02b94` only:
rename `prose.ts`/its test to `prose-text.ts` and update three imports, with no behavior
change. Reviewed bridge export SHA256
`94d021705e78727649361291936e68fb450eedbe03015aaaf69f4bf04d432969`, 14,614 bytes,
received through request `0c129bcb9c12498ab814fe6186b9000c`. The exact fix was applied
as `72be6d30d`; the web tree matches the owner's fix commit byte-for-byte. This is an
owner-supplied exception to the desktop-only edit boundary, not an independent web edit.
The owner reported 182 web tests, type checking and Next build passing; six renamed
prose tests also pass here. Root lockfile remains unchanged. A fresh normal preview-3b
can now reach the native shell/feature checks without repeating the known build failure.
Production-check tagging and publication remain separately held.

## Preview-3b running; Linux owner-mode prerequisites

Release-owner bridge `0fb70c2b1b3c479da8d78d8ccb1fef80` reviewed and tagged
`0f550538c40ce401d8081887eb2154ef9d6fbb7c` as normal `tala-desktop-preview-3b`:
https://github.com/helloluis/hiraia/actions/runs/46135509603 . They approved the
bounded production code with no blocking finding; execution still requires all-three
native local success. No production check from this harness has run.

The release owner's Linux host lacks a display server. Electron 45.5.0's explicit
`--ozone-platform=headless` passed all ten isolated shell checks and fourteen real
local feature checks here with DISPLAY and WAYLAND_DISPLAY unset. No sandbox,
webSecurity, certificate, GPU-security or session-encryption flag was changed.
Next was rebuilt after the owner's prose rename and passed. This remains Linux
source evidence, never native Windows/Mac evidence.

Owner bridge `081ae66db6634f84ab37ddb9a806ddc0` requested a library preflight.
`test/linux-preflight.cjs` runs ldd on the selected Electron binary and reports only
missing library names; owner mode stops before credentials/profile/network if it
fails. A negative control supplies a missing library and verifies that early exit.
Nine Node tests pass. On b11-dev, the owner reports missing GTK 3, cups, pango and
cairo; they own any private dependency prefix under their locked-package policy.
No package or service changes have been made on that host by this lane.

## Preview-3b: both Macs pass; Windows test-parser defect

Release-owner bridge `65e7b99ef9134ed1ae509950182330ef` confirms both native Mac jobs
passed all ten shell and fourteen real local-server feature checks. The fullscreen
transition fix works on both architectures, and persistent secure cookies survive
relaunch with the cookie-encryption fuse enabled and no Keychain workaround. Installer removal also completed. Windows
failed before building at `workflow.test.cjs` because its LF-specific regex did not
find the production step in the Windows checkout. Complete-set was skipped.

Reproduced with Git's actual CRLF checkout conversion:
`git -c core.autocrlf=true cat-file --filters HEAD:.github/workflows/tala-desktop.yml`.
The converted bytes contain CRLF; the old regex fails and normalization makes it
match. The test now normalizes input and runs the full gating assertions against
both LF and CRLF cases. No workflow condition or application behavior changes.
A normal preview-3c is required for Windows's first native local feature walk and
the first complete set. Production execution remains held until that set passes.

## Preview-3c Windows diagnosis; owner-mode run 2

Run https://github.com/helloluis/hiraia/actions/runs/46136398872 at `d2a3c74a7`:
both Macs passed again. Release-owner bridge `41960af4598c4974972039a02c8931cf`
confirms Windows installed, passed all ten packaged shell checks, and uninstalled.
Its first local feature step failed: sixty health probes did not return OK, while the
Next process remained running. No Electron feature page launched and no fixture API
request occurred. The previous harness discarded response/error details and deleted
its private server log, so the cause is not yet known. No complete set was collected.

The reviewed Windows evidence ZIP was received through bridge request
`aec08900a8c2466aae9ac8d78b883342`; its 3,294 bytes and SHA256
`5c567e938bc0fae6515005dcad462cef90000d80632d84cd82c5aa9bbbfc6533` match the
owner's GitHub export. The actual shell receipt confirms packaged=true, ten passes
and zero non-loopback TCP connections; the local receipt confirms no health nonce.

The next diagnostic candidate records measured health status/error code, process exit
code and one bounded, scrubbed startup-error line before any registration. Raw server
logs and bodies are not retained. Eleven Node tests, including redaction controls, pass;
the modified startup path and all fourteen local feature checks also pass on Linux.
This instrumentation supplies missing evidence; it is not a claimed Windows fix.

Owner production mode ran on b11-dev only, 10:45:57–10:46:26 UTC, run
`owner-20261128-2`, with the retained synthetic account. It created one labelled plan
and nine sections, then timed out before any AI submission. Five total write requests
(three seed, login, logout); zero section/slide requests, zero blocked requests and
no new generation jobs/provider calls/cost, confirmed by the owner's read-only audit.
The labelled lesson remains for reuse. Run 1 failed in a non-git export before network
contact; the owner corrected that prerequisite with a sparse worktree for run 2.
Reviewed receipt SHA256:
`eb4beefc024245d0262c3bab2e2f3b2b767f58fe5677d6da61c710dcd585f99e`, 13,326 bytes.

Source establishes a necessary correction: `EditorScreen.tsx` renders Rewrite only
when `ed.cls` exists. The standalone fixture cannot show it, regardless of wait time.
Owner bridge `1134f96bc4894947b797aef9f75eef7e` accepts a revised bounded fixture for
review: one separate labelled school year/class, link only the existing test plan,
no profile change or existing class edit, and consistent grade-group IDs. Owner mode
retains these test records; ephemeral native mode deletes them with its account.
The revised production code must be reviewed before another run; no blind retry.

## Preview-3d names the Windows startup cause

Release-owner bridge `883a3c96bc6f4bc09c337af6e402d786`: run
https://github.com/helloluis/hiraia/actions/runs/46138434327 passed both Macs again;
Windows passed build, install and ten isolated shell checks, then health returned 500.
The new diagnostic named `Invalid curriculum pack metadata: english-bow-2026-g10.json`.
The committed pack declares 153,117 bytes. Windows Git checkout adds 2,602 carriage
returns, yielding 155,719 bytes, and the unchanged server correctly rejects it.
The desktop app does not contain this server; production Linux uses the original bytes.

The workflow now disables Git CRLF conversion on the temporary Windows runner before
checkout. An early check compares every curriculum pack to its exact Git blob and its
declared byte count; it never rewrites data or relaxes server validation. The actual LF
packs pass, and a deliberate CRLF conversion fails both independent checks. A normal
preview-3e is needed for native verification. Production-check execution and publication
remain held; no complete installer set exists yet.

## Revised production fixture, awaiting review and execution

Owner bridges `1134f96b` and `f0735a0f` confirmed the class requirement and approved
the stricter write design in principle. Owner mode now requires the private reviewed
run-2 receipt, reuses its plan/nine section IDs, and creates only two new labelled
records: a separate year and class. Only that plan's placements/grade-group IDs change
during seeding. No profile write, existing class edit or account-library copy is allowed.
The account, lesson and new year/class stay for inspection. Native mode uses the same
fixture shape and deletes it with its ephemeral account.

Measured offline with the actual web apply helper and sync engine: one Content rewrite
sends **11 mutations**, including eight unchanged section puts. The guard accepts that
real payload, requires the eight canonical digests unchanged, exactly one new Content
revision and the expected AI-marked plan, and forbids a second application or unrelated
mutation. Fourteen Node tests pass, including negative controls for profile/year/class,
other sections, altered titles, duplicate/replayed batches and unsuitable resume receipts.
The real reviewed run-2 receipt passes the offline identity preflight.

The same class-linked fixture passed the real local UI walk here: Content and its Rewrite
button are visible, all fourteen feature checks pass, the fixture saw 325 requests and
the Chromium netlog had zero non-loopback connections. This is unpackaged Linux evidence
with a temporary database and no AI provider, not native or production-success evidence.
UI failure reports now identify the exact selector step with counts/visibility only.
There has been no new live attempt from this revision.

## Preview-3e: Windows features pass; teardown failure isolated

Owner bridge `129a239bf995414db0780eeb51aa2c6e`, run
https://github.com/helloluis/hiraia/actions/runs/46139259436 : both Macs succeed;
Windows passes its 20-pack byte precheck, ten installed shell checks and all fourteen
local feature checks for the first time. The Windows receipt shows local health 200
on attempt 2, 312 fixture requests and zero non-loopback TCP connections.
Reviewed export independently verified here: 482,531 bytes, SHA256
`840d1263dbc1a97a6f4f467c43c64eb8f602cb19e5a299d8a810a18260a0a02e`.

Forty-one milliseconds after its last PASS, the test proxy's error handler called
writeHead(502) after response headers were sent, raising ERR_HTTP_HEADERS_SENT. The run
failed and complete-set correctly remained skipped. This is teardown evidence, not a
feature failure and not a successful pipeline. The previously proposed 3f tag was held.

The replacement proxy destroys an incomplete response after headers, sends 502 only
before headers, handles upstream stream errors and closes upstream requests when the
client disconnects. Fixture connections now close before the local server is stopped.
A real loopback socket test deliberately resets upstream before/after headers and
disconnects the client; all paths finish without an uncaught exception. Reports record
teardown completion only after cleanup, and collection rejects a pending teardown even
if every feature result passed. Shipping app, web/server and workflow are unchanged.
Fifteen Node tests pass. The changed local walk passes fourteen feature checks on
Linux and exits 0 with teardown=completed, 318 local requests and zero non-loopback
connections. The replacement still needs the native run; no complete set is claimed.

## Replacement 3f reviewed and running

Owner bridge `e7b52d2006ac4e5c98e716444a695389` accepted all three candidate commits,
independently passed the 15 Node/offline fixture checks and Linux feature walk, and
tagged `2078b7f5d` as `tala-desktop-preview-3f`:
https://github.com/helloluis/hiraia/actions/runs/46140401357 .
The owner fixture and actual-artifact rollback driver have no blocking review findings.
At the owner's suggestion, the production sync acknowledgement wait is raised from
10 to 30 seconds before run 3 to accommodate the client's debounce/network delay.
The per-check/overall deadlines and all request/mutation/AI caps remain unchanged.
Owner run 3 still requires their invocation and before/after audit; no result is claimed.

## Owner real-AI run 3 passed; native 3f upload race investigated

Owner bridge `69de942bb335453989dbd3a291bb4a39`: run `owner-20261128-3` at
`f7c043b89`, b11-dev Linux/headless, completed once with exit 0. One real Content
rewrite, sync 200 with eleven `applied` results, seven total HTTP writes, zero blocked
requests. Independent receipt read-back: 9,975 bytes, SHA256
`eb14f3a6761ffcdf32760a74991a4d789d93165a98a0a3899529aa8ad7f541b0`.
The owner's host audit found one new provider call (DeepSeek, reported US$0.00077),
one Content revision, exactly the two labelled year/class records, plan linkage/AI flags,
and only Content data changed. The other eight sections and profile are unchanged.
The exact fixture inventory remains private; it is consumed and will not be replayed.
This is Linux production AI evidence, not Windows/Mac AI evidence.

Native preview-3f `46140401357`: Windows and arm64 succeeded, including safe teardown.
Intel passed ten shell and eleven feature checks, then no upload/navigation followed
the direct setInputFiles call. Owner bridge `f6a26db9` supplies the 60-second timeout,
empty My own slides screenshot, healthy sync and completed teardown. A hydration race
is a supported hypothesis, not a proven app defect. Both requested follow-up tags remain
held, and complete-set was skipped.

The revised local upload check waits for the page's client-effect list response, clicks
the real React Upload button and observes its file chooser before selecting once. It
requires the upload-session response and exactly one begin request, then the existing
saved-edit/export checks. There is no blind re-selection. The report retains each stage,
response codes and fixture-side begin count, so a future failure distinguishes readiness,
no request, server response and navigation. No shipping app or server change is needed.
The revised Linux walk passes all fourteen checks and completes teardown; the chooser
was observed, list and begin responses were successful, and exactly one begin request
reached the fixture. The earlier Windows byte-preservation and proxy fixes are now
natively proven. This next run changes the upload readiness condition instead of
repeating those resolved approaches or the same immediate file selection.


## Preview-3g, native production check and controlled failure — complete

Normal preview [46141524544](https://github.com/helloluis/hiraia/actions/runs/46141524544)
at `c8d99c048` passed all three native jobs and complete-set. Each packaged app passed
10 shell and 14 actual local-server checks, with completed teardown and exactly one
upload-begin request. Fixture counts were Windows 329, arm64 337, Intel 330; every
Chromium netlog recorded zero non-loopback connections. Release-owner bridge
`ccc8048453cb485caa5e666e18a541d6` supplied the reviewed complete set and evidence.
The full archive, all three installer bytes/hashes, and all three native evidence
archives were independently verified on b11-002. The public GitHub artifact digest
matches the reviewed HTTPS download and the transferred bytes.

Dedicated production check [46142209678](https://github.com/helloluis/hiraia/actions/runs/46142209678)
at the same source passed all local checks again, then one real Content rewrite and
one real slide generation/application per OS. All receipts report 10 total write
requests, zero blocked requests and self-delete 200 followed by auth/me 401. The owner
held the deploy lock and audited all three cohort identities afterwards: no user,
record, session, generation/deck job, deck, upload, usage or quota row remained for them.
Exactly six provider calls completed, with no retries; deleted-spend delta US$0.006358.
No upload/R2 write or teacher-data edit occurred. Receipts and host audit were separately
hash-verified here. Owner bridge `301d01bfe40945e19e0fed8b6d297c2b` is the live audit
source; no implementation-agent production query or further AI run was made.

The second complete manifest says `tala-desktop-preview-production-1`, while the first
says `tala-desktop-preview-3g`; source commits match. Owner bridge
`bc3909a329df4735bf6de5425ce5444c` corrects their earlier unverified statement that these
were the same release identity. The two real sets have distinct tag/source tuples and
slightly different installer bytes. Nothing was relabelled for the rollback exercise.

Controlled failure [46142841866](https://github.com/helloluis/hiraia/actions/runs/46142841866)
at the same source deliberately failed Intel before building. Windows and arm64 passed;
complete-set and every production-check step were skipped. Public GitHub job/artifact
metadata independently confirms no Intel or complete artifact. No current web release,
production pointer or download was changed. No further tag or unchanged retry is pending.

All earlier failed attempts, withdrawn local-only claims and the separate five-account
cleanup question remain recorded above. Native production-test approval does not rewrite
that incident history or authorize publication.


## Final artifact read-back and local rollback — 28 November 2026

Both reviewed complete archives and their original manifests were independently
verified on b11-002, along with all six installer hashes/sizes and PE/UDIF headers.
The second archive is 368,671,271 bytes, SHA256
`c4a8eca1cce1a8ed9c2ba68c39715ec9a9814b457c5bd6f29f5adc64b57ba521`.
Its release identity is `tala-desktop-preview-production-1`; it is the candidate because
those exact packaged binaries also completed the bounded real-AI checks.

The reviewed actual-artifact rollback driver completed with exit 0 and all five checks
passed. It served the real installer bytes through temporary loopback HTTPS, preserved
latest on forced Intel HTTP 503 and stale-pointer conflict, promoted the second whole
set, and restored the first pointer byte-for-byte. Evidence is committed as
`evidence/actual-artifact-rollback-20261128.json`. This is local transaction evidence,
not a production promotion. No additional native build or live AI attempt was needed.

Release-owner integration review `0c071794` is reflected in the proposal: disk-based
latest reads, strict static nginx routes in their window, warnings before links, a neutral
page title and labelled source commit, explicit TypeScript narrowing, and publication
restricted to the exact approved release/source identity. All twelve Filipino lines
were supplied by their existing owner through bridges `7001b495` and `e7bed28b` and
copied unchanged. Their English-warning scope clarification was adopted. The complete
candidate report retains all unverified manual checks.


Final proposal validation: the strict standalone TypeScript check exits 0; the existing
manifest-parser negative controls pass. The actual candidate manifest stays hidden while
its status is preview. An in-memory copy shaped like the publisher's released output is
accepted with all three exact byte counts/URLs; removing one artifact hides the section.
The original manifest file is unchanged, and no network/publication action was performed.
English/Filipino dictionaries have the same twelve keys. No shipping package, workflow,
web/core/server source or root dependency file changed in this documentation handoff.


## Publication approved; publisher permission fix — 29 November 2026

Luis `rq_vcfhuwyk`, 09:53 Manila, verbatim: “Let's push them out as previews to
tala.hiraia.org. let's rework the homepage to have a Download section similar to the
main Hiraia homepage with different available OS builds.” Owner bridge `031022d2`,
ledger `0146014bf`, confirms the exact production-check-1 0.1.0 set, permanent hosting,
homepage OS downloads and scoped pipeline integration are approved. The publication
waiting-for-user gate is cleared. At this checkpoint the old five-account cleanup was
still separate/pending; Luis later closed it by retention in `rq_df5s6vtq`.
The release owner remains the sole host/deploy operator; demo.21's new CI installers
are not covered for promotion and will leave the approved production-1 pointer intact.

Owner integration `0da9aef4a` is under review. Its eight manifest/reader/render tests
pass independently here in a regular-file review export, using unchanged dependencies.
Core/server implementation, desktop package/workflow and root dependency files match
`fc3e57317`. The owner owns a small deep-link correction: select the OS and scroll to
the section. No shared integration file is edited from this lane.

The owner found the publisher's mkdtemp/mkstemp defaults left new directories 0700 and
the latest pointer 0600. Both failures were reproduced by new negative controls before
fixing the tool. A chmod after promotion leaves a transient unreadable pointer and is
not atomic from the web service's perspective. The tool now sets 0755/0644 before the
immutable rename/pointer replacement, independent of operator umask. Only the validated
public set is affected; source files, existing root/ancestors and unrelated files keep
their modes. Exact retry repairs older private staging; a symlinked manifest is refused.

Four publisher tests pass, including umask 0077, existing-set repair, the pointer's mode
at replacement, and a forced replacement failure retaining the prior bytes/mode. The
final tool also passes all five actual-installer HTTPS/rollback checks (19 requests).
Evidence: `evidence/publisher-permissions-20261129.json`. All staging stayed temporary
and local. The approved installers and their original manifest bytes are unchanged;
no renderer, packaging config, package lock, native workflow or production host changed.


## Published previews and independent verification — 29 November 2026

Release-owner bridge `0cbae802` reports demo.21 deployed at
`3e5147553818071dd23c62389c8f91bca1bc43e6` and the exact approved production-check-1
0.1.0 set published. The 04:30 UTC window did not run: the owner's idle-agent unload
killed its in-session timer before any push/backup/host change. After Luis's later
message, the actual locked window ran 07:25:17–07:32:11 UTC. No additional publication
approval was requested. Owner ledger completion is `76ef173a9` on `tala-v1-filipino`.

Independent full public read-back passed at 07:32:30 UTC. All three installer hashes,
sizes and headers match the approved candidate. The immutable manifest remains
`c87fbd2c…`; latest is 2,733 bytes, `0cf73d3f88d60d1cff4787194f672b1ed61cbc95ee350e8fd23f3e4867fe1b4b`,
stable before and after the downloads. Both Android manifests match their baseline
byte-for-byte. Four public browser cases (EN/FIL, 1280/390) passed all six check groups,
with 354 allowed GETs and no HTTP errors. The initial pass's denied-count assertion
failed on blocked Cloudflare analytics GETs; the preserved report shows the UI groups
passed. Only the evidence assertion changed; the off-origin/write block stayed intact.
No sign-in, AI call or production mutation ran from this lane.

Automatic release-tag run `46237956731` is successful on Windows, Mac arm64, Mac x64
and complete-set, independently confirmed through the public GitHub API. Those new
demo.21 artifacts remain CI-only. Published downloads still point to the exact c8d99c048
production-check-1 set. Remaining interactive/Materials/generated-multigrade gaps are
unchanged. The old five-account cleanup decision was pending at publication and was
later closed by retention in `rq_df5s6vtq`.

Publication exposed one publisher request-header defect: the host's default Python
User-Agent received Cloudflare 403. The first attempt left no pointer/lock/temp files;
the owner inspected this and used a named-agent wrapper for the successful attempt.
The follow-up adds the explicit `tala-stage-release/1` header, preserving TLS, URL,
hash/size and atomic pointer protections. A local HTTPS regression failed with 403
before the fix; all four publisher tests pass after it, and one public manifest read
using the fixed function passes. No new promotion, deployment or native rebuild ran.

Permanent links, exact hashes, current pipeline behavior and evidence are in
[PUBLICATION-20261129.md](PUBLICATION-20261129.md). The old candidate remains a dated
historical record with a prominent link to the publication report.
# 29 November 2026 — separate source-preservation integration candidate

- Luis authorized scoped preservation commits and ordinary branch pushes after trigger
  review. No product tag, native build, deployment or publication was run for this patch.
- Three retention-doc corrections are preserved in `49aca3779`; the five old synthetic
  accounts remain by Luis's decision. No cleanup question is open.
- Full isolated worktree `desktop-checkin`, branch `audit/tala-desktop-checkin-20261129`,
  starts at demo.21 `3e5147553` and merges the accepted desktop follow-up/retention docs.
  The main/shared checkout and published artifacts are untouched.
- Coordinator-owned common gate v2 is copied with its exact hashes; the updated common
  fixture quotes Windows Python executable paths. Build, collection and publication
  entrypoints bind clean reviewed full source to a freshly read GitHub ref. Historical
  installer tags are checked independently of the publisher's current source.
- CI consumes explicit owner review JSON from the annotated tag. It never grants rights
  or trigger approval itself. A byte-verified temporary Git snapshot supplies only the
  isolated web fixture because the unrelated full-workspace mobile lock mismatch remains.
- Fixture results: common 12/12; Python desktop/publication 19/19; Node 18/18, on Linux.
  Real loopback HTTPS rollback remains covered. No native evidence for the NEW hooks.
  The first Node run failed before the Linux dependency negative control because this
  new worktree had no package dependencies; reusing dependencies with the identical npm
  lock made that fixture pass. No production access or unchanged retry occurred.
  A real Git-projection check then found this release has no optional `patches/`
  directory; the exporter now omits that absent path, with a regression fixture.
  The next check exposed the legacy sparse pattern `brand` was also absent: the real
  path is `packages/brand`. After inspecting every projected path, the exporter uses
  that actual path and tests a full Git projection as well as synthetic repo layouts.
- [CHECKIN.md](CHECKIN.md) describes adoption, exact scope, review/tag format, full-tool
  host prerequisite, append-only receipts, failure reconciliation and retention limits.
- Raw CI preservation remains pending with the release owner; permanent published
  installer URLs/hashes and the earlier native evidence remain as previously recorded.
- The confirmed offline-materials brief (`rq_mak6xtbp`, `rq_48hghuan`) is a separate
  implementation lane. It changes the future product scope but is not mixed into this
  preservation patch and does not authorize a new production release.

# 29 November 2026 — preservation workflow context correction

- Coordinator reported GitHub validation run `46263148719`: zero jobs/runners for
  pushed `5fc9f50`; `runner.temp` is unavailable in job-level env. This is a real
  defect in the preservation workflow, before any native or product execution.
- Both jobs now initialize external paths in their first step via `RUNNER_TEMP`
  and `GITHUB_ENV`, before checkout. No source guard, native gate or trigger changed.
- Official actionlint 1.7.12 (release checksum verified) accepts the corrected full
  workflow. Two injected copies, each restoring the invalid context in one job,
  are both rejected. Node suite 19/19 passes, including parsed job structure and
  actual initializer execution. The validator's JSON is retained beside the bundle.
- An initial manual lint invocation used the wrong working directory and found no
  file; no validation claim was made from it. The committed checker resolves the
  root independently. No new product build/tag/deploy or common-runtime change.
- This bounded follow-up is separate from offline product WIP. The previous bundle
  remains retained; the new ordinary fast-forward must be reviewed/pushed before
  release-lane integration. Native execution of these new hooks remains unverified.
- Owner pushed `9843d1429` ordinary fast-forward; no GitHub validation failure or
  native workflow was triggered. Fresh common-gate remote verification passed here.
  Owner review caught an undeclared `js-yaml` test import. The follow-up removes it
  without changing package/lock files: bounded initializer-block extraction plus
  execution, with actual full YAML/context validation still performed by actionlint.
  The Node workflow test is part of CI `npm test`; actionlint remains pre-push only.
