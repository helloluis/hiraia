# Tala desktop build and verification

This package displays `https://tala.hiraia.org` in a sandboxed Electron app. It does not
bundle a backend, add an offline sync system, or fork the web UI. The existing website
updates when Tala is deployed. **The installed Electron binary does not auto-update**;
install a newer build from the download page when one is released.

The unsigned **0.1.0 previews are published** at [Download Tala](https://tala.hiraia.org/download#desktop).
See the [29 November publication record](PUBLICATION-20261129.md) for permanent installer
links, exact hashes, source commits, independent public checks and the remaining test limits.

## Rebuild

Node 24 and npm; dependencies are pinned in the package's own `package-lock.json`.
The workspace exclusion prevents changes to the web/Android dependency lock.
For this candidate's new source-preservation gate, first follow [CHECKIN.md](CHECKIN.md):
full clean checkout, named external source review, freshly verified remote ref and
external operation receipts. This gate patch has not been deployed or exercised in
a new native CI run; it leaves the published previews unchanged.

```
cd packages/tala-desktop
npm ci --workspaces=false --no-audit --no-fund
node node_modules/electron/install.js
npm test
npm run test:electron
TALA_RELEASE_TAG=tala-v1-demo.N npm run build -- win32 x64
TALA_RELEASE_TAG=tala-v1-demo.N npm run build -- darwin arm64
TALA_RELEASE_TAG=tala-v1-demo.N npm run build -- darwin x64
```

Run Mac builds on Mac. Prefer native Windows for Windows packaging/testing (Linux
NSIS cross-packaging additionally requires Wine and is not native test evidence).
On a headless Linux test host: `node scripts/headless.cjs test/electron.cjs`.
No certificate discovery or upload happens in the build. Windows is unsigned; Mac
is explicitly ad-hoc signed, **not Developer ID signed or notarized**.

Release-tag versions are `0.1.N`, matching `tala-v1-demo.N`; preview versions are 0.1.0.
Each installer manifest records release tag, full source commit, dirty flag, platform,
architecture, Electron version, bytes and SHA256. The gate refuses dirty full source,
unreviewed commits and remote ref mismatches, then records installer hashes separately
from native test evidence.

## Pipeline and failure behavior

`.github/workflows/tala-desktop.yml` builds on `tala-v1-demo.*` release tags, plus
`tala-desktop-preview-*` for reviewed previews. It does not run on feature branches or
pull requests. Every architecture installs its actual produced installer, launches and
relaunches that copy for shell tests, and uninstalls it from the temporary runner directory.
The complete-set job requires all three native jobs and independently checks hashes,
metadata agreement, native shell-test records and local-server feature-walk records
before collecting artifacts. The feature walk builds the unchanged Tala web source,
starts it on loopback with a temporary database, and tests the installed desktop app.
This server and the fixtures are test infrastructure, not part of the installers.

Artifacts are named **unsigned preview, not for distribution**, expire after three days,
and require a signed-in GitHub user to download. The repo is public; these are unlisted,
not private. No GitHub Release, latest pointer or production download changes are made.

For a controlled missing-platform failure, the release owner can push a reviewed
`tala-desktop-preview-failure-N` tag. The Intel Mac job deliberately fails; the complete-set
job must remain skipped. Existing web releases/downloads are untouched. Retry by rerunning
the failed job only after fixing its cause, or use a new preview tag for a changed commit.
Never reuse a production artifact URL for different bytes.

The publication/rollback tool is implemented. Luis approved the exact 0.1.0 previews,
existing-host storage and download-page integration on 29 November (`rq_vcfhuwyk`);
the release owner controls the deployment window. Layout:
one immutable directory per release tag/full source commit, with all three artifacts and
`desktop-release.json`; a single atomic `desktop-latest.json` points at the whole set.
Promotion must verify downloaded bytes first and happen only by the release owner after
Luis approves. Rollback selects the previous complete manifest without deleting artifacts
or touching teacher data. The release-tag build workflow and host download integration
shipped in `tala-v1-demo.21`; promotion remains a separate release-owner operation.
The demo.21 tag exercised the full automatic build successfully. Its new CI artifacts
were not promoted over the approved production-check-1 previews.

On the Linux publication host, the destination parent must already exist. The tool creates
a new publication root and per-release directories as 0755 and validated installer/manifest
files as 0644. It sets the pointer to 0644 **before** the atomic replace, so a separate
post-promotion chmod is unnecessary. Existing root/ancestor permissions, source files and
unrelated files are preserved; the owner must configure the existing destination for the
web service. An exact retry can repair the older private-mode staging without changing bytes.
HTTPS read-back identifies itself as `tala-stage-release/1`. The first publication
exposed an edge HTTP 403 for urllib's default User-Agent; the explicit header removes
the need for an operator wrapper while retaining normal TLS and full byte/hash checks.

## Installation notes

- Windows: run the NSIS installer for your user. Unsigned builds may show an unknown
  publisher or SmartScreen warning. Verify the source and hash before choosing the
  per-app “More info” / “Run anyway” option, if your policy permits it.
- macOS 13 or later: choose Apple silicon or Intel, mount the DMG, and drag Tala to Applications.
  An unsigned/unnotarized app may be blocked. After verifying its source/hash, use the
  specific app's “Open Anyway” control in System Settings → Privacy & Security if permitted.
  Do not disable Gatekeeper globally. Ad-hoc signing only makes the binary structurally
  valid for local execution; it is not Apple approval.
- Uninstall the Windows app using Installed apps, or remove Tala.app on macOS. Neither
  action deletes the teacher's cloud account. The installer deliberately preserves the
  local profile, so sign out before sharing the computer.

## Security and verification boundaries

No preload/IPC API is exposed. Node integration is off in every renderer; context isolation,
sandbox, web security, HTTPS and normal certificate validation remain enabled. Only Tala
may navigate in-app; same-origin popups inherit protections. Other HTTPS destinations
require a native confirmation and open in the system browser. Other schemes are denied.
Downloads accept same-origin/blob documents with an allowlisted extension, prompt for the
save location, and never automatically execute/open bytes. Print is the existing web print
iframe/native dialog, not a filesystem bridge. Sessions use a separate persistent partition.

`test/electron.cjs` uses a real local HTTPS fixture with launch-time DNS mapping and
an ephemeral SPKI pin. There is no Playwright route interception. Unmapped hostnames
fail resolution, and Chromium network logs must show only loopback TCP connections.
`test/local-walk.cjs` uses the same boundary for packaged apps, or an explicit loopback
origin for source apps. It checks a unique local health nonce and the temporary SQLite
database before registration. It refuses a web checkout containing live `.env` files,
strips inherited provider/storage settings, and never calls a real model provider.

To run the local feature walk, first install/build the unchanged web app as the workflow
does, then run `node test/local-walk.cjs` (or `node scripts/headless.cjs test/local-walk.cjs`
on headless Linux). `TALA_DESKTOP_EXECUTABLE` selects an installed candidate. Tests delete
their temporary accounts/database/profile/certificate after use. Only synthetic screenshots,
documents and sanitized JSON reports remain under ignored `test-output/`.

Real Content rewrite and slide-generation success passed on all three native platforms
in a separately authorized production check. Native print/save dialogs, Office opening,
external-browser handoff and manual accessibility remain unverified. [STATUS.md](STATUS.md)
is the explicit matrix; [CANDIDATE.md](CANDIDATE.md) records exact artifacts and run evidence.
No test may use real teacher data, copy the production database, or regenerate the library.

`test/owner-auth-check.cjs https://tala.hiraia.org` is a separate, opt-in check requested
by the release owner for their retained account after a release. It requires
`TALA_DESKTOP_OWNER_READ_ONLY=1`, `TALA_TEST_EMAIL` and `TALA_TEST_PASSWORD` in that
owner's environment. It signs in, reads the main screens, signs out and deletes its
isolated profile. It never runs in CI; no credentials cross the bridge. It has not
been executed by this implementation lane.

Tool verification on 28 November 2026: Electron 45.5.0, electron-builder 26.18.0,
Playwright 1.65.1 and @electron/fuses 2.1.3 from the npm registry.
References: [Electron releases](https://releases.electronjs.org/),
[Electron security](https://www.electronjs.org/docs/latest/tutorial/security),
[Electron's macOS 13 minimum since v44](https://www.electronjs.org/blog/electron-44-0),
[GitHub hosted runners](https://docs.github.com/en/actions/reference/runners/github-hosted-runners).
Brand icon is copied byte-for-byte from `packages/tala-mobile/assets/tala-icon.svg`
at demo.20, rendered to 1024px PNG using pinned @resvg/resvg-js 2.6.2.
