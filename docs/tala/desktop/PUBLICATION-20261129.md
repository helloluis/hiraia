# Tala desktop previews published — 29 November 2026

The **0.1.0** Windows x64, Mac Apple silicon and Mac Intel previews are available on
[Tala's homepage](https://tala.hiraia.org/#download-windows) and
[download page](https://tala.hiraia.org/download#desktop), in English and Filipino.
An internet connection is required. The installed shell uses the existing live Tala
website and cloud account; it does not bundle a backend or offline sync system.

Luis approved the exact previews and homepage integration in `rq_vcfhuwyk`. The release
owner published them in the locked deployment window, 07:25:17–07:32:11 UTC. Web release
`tala-v1-demo.21` is source `3e5147553818071dd23c62389c8f91bca1bc43e6`. The approved
installer source remains **`c8d99c04851ea824877975e7f8503974d3382886`**, release
`tala-desktop-preview-production-1`, Electron **45.5.0**. Those two source identities are
deliberately different: the web integration does not relabel or replace tested binaries.

## Permanent installer downloads

| Platform | Installer | Exact bytes |
|---|---|---:|
| Windows x64 | [Tala-0.1.0-win-x64.exe](https://tala.hiraia.org/download/desktop/tala-desktop-preview-production-1/c8d99c04851ea824877975e7f8503974d3382886/Tala-0.1.0-win-x64.exe) | 121,509,249 |
| Mac Apple silicon, macOS 13+ | [Tala-0.1.0-mac-arm64.dmg](https://tala.hiraia.org/download/desktop/tala-desktop-preview-production-1/c8d99c04851ea824877975e7f8503974d3382886/Tala-0.1.0-mac-arm64.dmg) | 120,573,315 |
| Mac Intel, macOS 13+ | [Tala-0.1.0-mac-x64.dmg](https://tala.hiraia.org/download/desktop/tala-desktop-preview-production-1/c8d99c04851ea824877975e7f8503974d3382886/Tala-0.1.0-mac-x64.dmg) | 126,586,012 |

SHA-256 of the installer bytes:

| Platform | SHA-256 |
|---|---|
| Windows x64 | `a0e6922e9f321a397b9dd199d6d674191a9652e7c0754374e29ce41c9c241b7c` |
| Mac arm64 | `fb99be74891a89652d28b210a07e2ed104bab0ade1564aaaa7d2fad9103f9274` |
| Mac x64 | `04cdc7a069c3ebb071ccdd71cbc83613cfd0edab520fdd03dda2e4528c5e127d` |

The [original immutable manifest](https://tala.hiraia.org/download/desktop/tala-desktop-preview-production-1/c8d99c04851ea824877975e7f8503974d3382886/desktop-release.json)
is unchanged: 2,129 bytes, SHA-256
`c87fbd2cfba9687e58e5e4238882a03aca7d572c5fd8aee9313d40416d0cf035`.
Its original preview status is retained as provenance. The
[whole-set latest pointer](https://tala.hiraia.org/download/desktop/desktop-latest.json)
has published status, while the UI still labels the apps **Preview**. At verification it
was 2,733 bytes, SHA-256
`0cf73d3f88d60d1cff4787194f672b1ed61cbc95ee350e8fd23f3e4867fe1b4b`.

## Verification evidence

The [independent public report](evidence/public-verification-20261129.json) records:

- Full HTTPS downloads of all three installers match every approved byte count and
  SHA-256. Content types, attachment headers, `nosniff` and immutable caching are correct.
  The original manifest matches exactly; latest was byte-identical before and after.
- Both Android manifest responses are byte-identical to the pre-deployment baseline.
  The primary APK remains `com.hiraia.tala.next`; the separate experimental APK keeps
  its own `.next.qvac` identity. The release owner also verified the APK bytes.
- Four anonymous browser cases passed: EN/FIL at 1280 and 390 pixels. Each checked
  genuine Android links, all three exact desktop links, warnings before buttons,
  version, keyboard tabs, a fresh-page Mac deep link, full hashes/source on `/download`,
  and no horizontal overflow. Representative screenshots were visually inspected.
  The 354 allowed requests were GETs to Tala only; no HTTP error response occurred.
- Each browser context first proved a local POST was blocked before public access;
  the local server received zero requests. Cloudflare's injected analytics script
  stayed blocked. The first pass failed only its final denied-request-count assertion;
  that report is preserved. The revised assertion records only the measured blocked
  analytics GETs, with the network guard unchanged. No sign-in or production write ran.

The release owner separately reports 27/27 external route/byte checks and 244/244
production download-section browser checks. Their signed-in English regression was
35/35. Their homepage walk was 162/164, with two old assumptions about link counts and
APK content type; the multigrade walk was 19/20, with a label check before sync completed.
Their later read-only reopening found all four labels at 0, 3 and 8 seconds. These are
owner reports, not additional native feature evidence from this implementation lane.

The [demo.21 automatic run](https://github.com/helloluis/hiraia/actions/runs/46237956731)
passed all three native jobs and complete-set. Its tag and full source were independently
verified through the public GitHub API. Those new artifacts remain **CI-only**; they
did not change the published production-check-1 pointer.

The exact published binaries already passed native installed-app checks on Windows,
Apple silicon and Intel: ten shell checks and fourteen isolated feature checks per
platform, followed by bounded real Content rewrite and slide generation/application.
See the [candidate evidence and matrix](CANDIDATE.md). The production cohort self-deleted
and the owner's host audit was clean. No production AI test was repeated for publication.

## Updates, installation and remaining limits

Windows is unsigned. Macs are ad-hoc signed, without Apple Developer ID or notarization.
Expect SmartScreen/Gatekeeper friction; follow the per-app instructions on the download
page after checking the source/hash. Do not disable OS protections globally.

Release tags `tala-v1-demo.*` automatically build and test all three platform/architecture
installers. Feature branches do not publish. Only a complete verified set may be promoted
by the release owner; a failed platform leaves published downloads unchanged. The
[controlled missing-platform run](https://github.com/helloluis/hiraia/actions/runs/46142841866)
proved the complete-set gate, and the
[real-installer rollback exercise](evidence/actual-artifact-rollback-20261128.json)
passed five checks, including failed HTTPS verification and exact pointer restoration.

**Installed binaries do not auto-update.** Hosted features update with the website;
teachers download and install a newer desktop binary when it is released. Cloud lessons
remain in the account. [Install, rebuild and publisher instructions](README.md) apply.

Interactive OS warnings, native Save/print dialogs, physical printing, external-browser
handoff, exports opened in Office, and screen-reader/manual accessibility remain unverified.
Successful Learning Resources (Materials) AI rewrite and a generated multigrade
presentation also remain unverified. Placeholder multigrade assembly and real single-deck
generation were tested separately. Publication as a preview does not close these gaps.

## Release operations and follow-up

The release owner backed up the database, settings and nginx configuration before the
window; reported zero migrations, zero errors/5xx and unchanged data counts/libraries;
and released the deploy lock. For this first desktop publication, their recorded rollback
is: deploy `tala-v1-demo.20`, move the desktop latest pointer aside so the section hides,
then restore the backed-up nginx site. These are owner-only operations. Immutable files
are retained. For later whole-set rollback, promote the previous verified directory
with the current pointer digest as the compare-and-swap precondition.

The first promotion attempt received HTTP 403 for Python urllib's default User-Agent.
It left no pointer, lock or temporary files. After inspection the owner used a named-agent
wrapper with the same reviewed verifier; all byte checks passed before publication.
The follow-up tool change sends `User-Agent: tala-stage-release/1` directly. Its local
HTTPS regression reproduced the 403 before the fix, all four publisher tests passed
afterward, and one public manifest GET with the corrected tool passed. See the
[User-Agent evidence](evidence/publisher-user-agent-20261129.json). This fix is for the
next release; it changes no installed app or current host configuration.

The earlier five-account incident and withdrawn local-only claims remain recorded in
[STATUS.md](STATUS.md). Luis closed the separate cleanup question by retention on
29 November at 16:32 Asia/Manila (`rq_df5s6vtq`): keep the existing synthetic accounts
and test records, and do not ask the deletion question again. The three production-check-1
accounts already self-deleted and are not recreated. This decision caused no production
mutation, deployment or retention-policy change. No cleanup permission question remains.
