# Deploying Tala (tala.hiraia.org)

One process (Next.js serving the web app and `/api/v1`) under systemd on the apps host, behind nginx and
Cloudflare. SQLite file and the downloadable APK live in `/var/lib/tala`; secrets in `/etc/tala/tala.env`
(root, mode 600). Nothing here contains a secret value.

| File | Goes to |
|---|---|
| `tala.service` | `/etc/systemd/system/tala.service` |
| `tala.hiraia.org.nginx.conf` | `/etc/nginx/sites-available/tala.hiraia.org` (+ symlink in `sites-enabled`) |
| `tala.env.example` | template for `/etc/tala/tala.env` |
| `deploy.sh` | runs from the full release checkout, never copied ("Check-in gate" below) |

Release = a tag on the `tala-v1` branch (`tala-v1-demo.N`). Deploy, roll back and publish the APK only through the
check-in gate (below): `deploy.sh` builds beside the running release, switches, restarts, checks `/api/v1/health`
and puts back the previous release if the new one is unhealthy. Until the adoption plan (below) is carried out, the
host keeps the pre-gate copy at `/opt/tala/deploy.sh`, unchanged.

The APK and its manifest live in `/var/www/tala-download/` (outside the service state directory, whose mode systemd
resets to 0750 on every start, which nginx cannot traverse); the `/download` page reads the manifest at request
time and nginx serves the file. Publish them with `publish-apk` (below), not by hand.

## Check-in gate (fail-closed; the host is unchanged)

**This commit changes nothing on the host.** `/opt/tala/deploy.sh` stays the pre-gate copy, `/opt/tala/repo` stays
the sparse clone, and nothing is installed, restarted or published until the adoption plan below is carried out in
its own approved window.

`deploy.sh`, its rollback, the Android build and the Android publication (`checkin/tala_checkin.py`) stage, switch,
restart, build or publish nothing until the shared check-in gate has passed. The gate is `deploy/checkin_gate.py`
(frozen v2, sha256 `eddf0a48…`, pinned in `checkin/tala_checkin.py`) with `deploy/checkin-policy.json`
(`https://github.com/helloluis/hiraia`). The core operator guide is `deploy/CHECKIN.md` on `main` (`6531f18ce`); this
branch does not carry a copy.

The gate runs on a FULL clean release checkout, the authority, which must be exactly the remote ref in
`HIRAIA_RELEASE_REF` and match the owner's review in `HIRAIA_CHECKIN_REVIEW`. With nothing changed, it refuses:
- a copied script (outside a Git checkout);
- a sparse checkout or skip-worktree flags;
- any tracked or untracked change;
- a review of other source, or a review kept inside a checkout;
- a ref other than the tag being deployed;
- a remote tag that moved;
- any other gate.

The release is then built from an exact projection of the supported host set of the verified commit, byte-verified
against it (`checkin/PROJECTION-CONTRACT.md`). The full tree cannot be installed frozen because of
`packages/tala-mobile`; the lock stays unchanged. Evidence goes to `/var/lib/tala-release/receipts/<tag>/<UTC stamp>/`,
where each file is created once and never replaced.

Hosts must carry **no `url.*.insteadOf` rewrite** in any Git config, because the gate's remote check follows them. The
public repository needs no credentials; if one is ever needed, use an ephemeral existing `gh` helper, never a stored
key.

Tests (sandboxed, no network, no real build): `python3 -I -B packages/tala-server/deploy/checkin/test_tala_checkin.py`.

**Review** (the release's owner, before the window, on a full clean checkout at the tag). The command runs the named
tests, scans the changed files for secrets, large blobs and restricted types, and records the rights/privacy and
workflow-trigger review. Copy the resulting JSON to `/var/lib/tala-release/reviews/`:

    python3 -I deploy/checkin_gate.py review --base <previous release tag> --reviewer "<name>" \
      --test "python3 -I -B packages/tala-server/deploy/checkin/test_tala_checkin.py" --test "<other tests>" \
      --rights-reviewed --triggers-reviewed --output <outside the checkout>/<tag>.json

**Deploy** (root on the host, after adoption):

    git -C /opt/tala/release-checkout fetch --force origin refs/tags/<tag>:refs/tags/<tag>
    git -C /opt/tala/release-checkout checkout --detach refs/tags/<tag>
    HIRAIA_RELEASE_REF=refs/tags/<tag> HIRAIA_CHECKIN_REVIEW=/var/lib/tala-release/reviews/<tag>.json \
      /opt/tala/release-checkout/packages/tala-server/deploy/deploy.sh <tag>

The steps run in this order:
1. The gate checks the checkout (preflight).
2. A fresh gate check of the checkout (`fresh-before-projection.json`), then the host set of the commit is written
   from Git's objects into a NEW `/opt/tala/releases/<tag>` and byte-verified.
3. The frozen install and the build run there.
4. A fresh gate check of the checkout (`fresh-before-switch.json`) runs before anything is recorded. Then the
   projection is checked again, and the build and lock-integrity records are written. A moved tag or a changed
   checkout stops the run here: nothing is switched or restarted, and `current` and `build.env` stay as they were.
5. The symlink is switched and the service restarted.
6. Health must answer JSON `ok: true` with exactly `<SERVER_VERSION>+<tag>` within 30 tries.
7. `receipt.json` binds the three records and both fresh checks.

An existing or live release folder is never rebuilt in place. If health or the receipt fails, the release that was
live at preflight is put back, but only when it is unchanged since preflight (`recovery.json`). Otherwise it is left
for a human.

**Roll back** to a retained, gated release without building:

    HIRAIA_RELEASE_REF=<the checkout's exact ref> HIRAIA_CHECKIN_REVIEW=<its review> \
      <checkout>/packages/tala-server/deploy/deploy.sh --rollback <tag> \
      --recovery-receipt /var/lib/tala-release/receipts/<tag>/<stamp>/receipt.json

The receipt must be that release's own deploy receipt. Its three records must sit beside it and still match the
release: projection, web build and lock integrity. The health label is checked too. A rollback never takes new source.

**Pre-gate releases (up to `tala-v1-demo.21`)** have no receipts, and none is made up for them. The historical
recovery path stays manual:

    ln -sfn /opt/tala/releases/<tag> /opt/tala/current.new && mv -Tf /opt/tala/current.new /opt/tala/current
    printf 'TALA_BUILD_ID=%s\n' <tag> > /opt/tala/build.env && systemctl restart tala

Then check `GET /api/v1/health` for `0.1.0+<tag>`.

**Android build** (a full clean checkout at the release ref, on the dev box):

    PATH=<Node v22.23.4 bin>:<pnpm 9.15.9>:$PATH HIRAIA_RELEASE_REF=<exact ref> HIRAIA_CHECKIN_REVIEW=<review> \
      python3 -I -B packages/tala-server/deploy/checkin/tala_checkin.py build-apk --variant demo \
      --expected-signer-apk /home/b11/tala-takeover-20261125/android-archive-20261129/files/tala.apk [--projection <new dir>]

On b11-dev, Node v22.23.4 comes from mise (`~/.local/share/mise/installs/node/22.23.4/bin`) and pnpm 9.15.9 from the
corepack cache (`~/.cache/node/corepack/v1/pnpm/9.15.9/bin/pnpm.cjs` behind a `pnpm` shim). This is the same route as
the projection contract's real run. The steps (docs/tala/desktop/ANDROID-BUILD-WORKSPACE.md):

1. Refusals before anything runs:
   - any `--out` other than the scripts' fixed `/tmp/tala-apk`, or stale outputs there;
   - `NODE_PATH` or `TALA_DESKTOP_FIXTURE_WORKSPACE` set;
   - a projection folder that exists, or one with a `node_modules` in any ancestor;
   - tools that are not exactly the pinned versions;
   - the **existing-file preflight (metadata only; not cryptographic signer proof)**: both
     `~/.config/hiraia/tala-next-demo.keystore` and `tala-next-demo-signing.env` must already exist as regular files of
     this user with mode 0600. They are checked by `lstat` only, never opened or hashed; without them `sign-demo.sh`
     would create a NEW key;
   - sourcing `~/.config/hiraia/build-env.sh` in a subshell must keep the same Node and pnpm first on PATH, add no
     `NODE_PATH` or `TALA_DESKTOP_FIXTURE_WORKSPACE`, and give an `ANDROID_HOME` with `build-tools/36.0.0/apksigner`
     and `aapt2`;
   - `--expected-signer-apk` must be the published demo.1 `tala.apk`: sha256 `e57b860b…`, 22,785,838 bytes.
2. The gate on the full checkout: the authority.
3. The Android projection is written from Git's objects into a new folder outside the repository:
   - `packages/tala-mobile/` (with `modules/tala-offline`), `packages/tala-core/`, `packages/tala-web/`,
     `packages/tala-server/` and `packages/brand/`;
   - `packages/tala-desktop/scripts/build-offline.cjs` and `checkin.cjs`, its only local require in Android mode;
   - `tsconfig.base.json`, which `tala-web/tsconfig.json` extends and esbuild reads;
   - the four `packages/tala-mobile/build-workspace/` files as root install metadata.

   It is byte-verified, and every source path → projection path with its hashes goes into `android-projection.json`.
   The mini lock must be the reviewed `b7146d28…`.
4. `CI=true pnpm install --frozen-lockfile` runs in the projection. The mini lock must still be byte-identical, and
   nothing may be missing, changed or added outside `node_modules`.
5. A fresh gate check, then the existing-file preflight and the build-env check again, then the UNCHANGED
   `packages/tala-mobile/scripts/build-demo.sh` runs inside the projection. It signs with the existing external demo
   key through `sign-demo.sh`; the wrapper never reads a key.
6. After the build:
   - every original projected file must still match byte for byte, and the lock must be unchanged;
   - every added file must lie under one of the recipe's generated-output roots:
     `modules/tala-offline/android/src/main/assets/tala-offline/` (`build-offline.cjs android`), `dist/`
     (`expo export`), `.expo/`, `android/` (`expo prebuild` with its Gradle build and caches) and
     `modules/tala-offline/android/build/` (Gradle's build of the autolinked module), all under
     `packages/tala-mobile/`, plus any `node_modules/`. Anything else is refused;
   - the accepted outputs are recorded in `android-generated-outputs.json`: path, size and sha256, capped at 20,000
     entries per root with a digest over all of them. `node_modules` folders are listed but not hashed; the lock
     record binds them;
   - the APK must be signed with the same certificate as demo.1 (SHA-256 digests from
     `apksigner verify --print-certs`), and it must be `com.hiraia.tala.next`, versionCode 2, versionName
     `1.0.0-demo.2`, read with `aapt2 dump badging` and matching the descriptor (`android-signer-check.json`).
7. Another fresh gate check, then `build-receipt.json` (operation `tala-android-build demo …`). It binds the APK and
   descriptor hashes, the projection tree id and the projection record. It also binds `android-lock-record.json`
   (build-workspace lock `b7146d28…`, the installed lock, and the root lock, recorded as not used), the generated
   outputs, the existing-file preflight (metadata only), the signer check and both fresh checks.

The QVAC and standard-check variants (`build-variant.sh`) are out of scope and refused: that script does not build the
offline reader that `build-demo.sh` builds, and it was never proven in this projection. Coverage: fixture tests only.
No real install, native build or signing has been run through the wrapper.

**Android publication** (root on the host, after adoption):

    python3 -I -B <checkout>/packages/tala-server/deploy/checkin/tala_checkin.py publish-apk \
      --apk <tala.apk> --manifest <tala-apk.json> --build-receipt <build-receipt.json> \
      --expected-live-sha256 <sha256 of the live tala.apk, or absent>

The publication:
- holds the publication lock `/var/www/tala-download/.promotion-lock`, the same convention as `stage-release.py`;
- checks the tooling checkout (gate), the APK's source commit against its remote ref (historic artifact), the build
  variant, both files against the build receipt, and the manifest against the APK;
- compares and swaps the live pair against `--expected-live-sha256`;
- keeps both the new pair and the live pair in `/var/lib/tala-release/apk/<sha256>.<sha256>/`. Each copy is checked
  against the receipt's hashes before it is put in place; an attempt that differs is kept, with its reason, and
  refused;
- re-checks the source ref, the tooling and the live pair right before the swap, then, immediately before the live
  writes, both retained files against the build receipt's hashes;
- inside one guarded step: replaces both files (APK first), reads each back with `curl` over full TLS at its stable
  address (`/download/tala.apk`) and with a `?sha256=` cache-bust, and writes the receipt with that proof. Every
  staged copy (before its rename), the file on disk, the stable address and the cache-bust must all equal the
  receipt's recorded hashes (the build receipt, or for a rollback the recovery receipt); nothing is ever re-baselined
  to what landed. Any failure, the second write included, puts back exactly the pair that was live before.

A cached stable address therefore fails safely; purge the cache, then retry. Roll back with
`… tala_checkin.py rollback-apk --recovery-receipt <an earlier publication receipt> --expected-live-sha256 <live>`.

**Adoption plan (its own approved window; NOT done).** Nothing below happens in this commit:
1. Measure on the rehearsal VM: a full clean clone used only for releases, `GIT_LFS_SKIP_SMUDGE=1 git clone
   --filter=blob:none https://github.com/helloluis/hiraia /opt/tala/release-checkout`. Blob-less is fine; sparse is
   not.
2. Rehearse there: run `checkin/projection-check.sh <tag> <out>` (it passed on b11-dev for `b354ab034`; see the
   contract), then a full deploy, a rollback and an APK publication against a rehearsal download folder.
3. In the window: `install -d -m 700 /var/lib/tala-release /var/lib/tala-release/reviews`, make the clone, and
   replace `/opt/tala/deploy.sh` with a stub that refuses and names the checkout.
4. Change the dev-box release-window wrapper (`release-desktop/window-desktop.sh` today) so its deploy stage runs
   `<checkout>/packages/tala-server/deploy/deploy.sh <tag>` with the two variables, and its preflight copies the
   owner's review JSON to the host.
5. The first gated release becomes the first gated rollback target. Until then, rollback uses the manual path above.

## Desktop previews (Windows and Mac, from `tala-v1-demo.21`)

The homepage Download section (`/#download`) and `/download#desktop` show the desktop installers only from ONE
whole-set pointer, `/var/www/tala-download/desktop/desktop-latest.json`. Anything missing, partial, mixed or not
approved hides all three desktop builds; Android is unaffected. Which sets may be shown is decided in
`packages/tala-web/src/features/download/desktop-manifest.ts`: an approved preview with exactly its tested source
commit, or a set built from a `tala-v1-demo.N` tag.

Building is automatic; publishing is not.
- Every pushed `tala-v1-demo.N` (and `tala-desktop-preview-*`) tag runs `.github/workflows/tala-desktop.yml`: Windows
  x64, Mac Apple silicon and Mac Intel are built and tested natively, and only when all three pass does the complete-set
  job collect one artifact (kept 3 days). Nothing is uploaded anywhere else. Installed apps never update themselves:
  teachers download a newer version from the page.
- A set is published only by the release owner, in a deploy window holding the hiraia deploy lock, after reviewing that
  run's native evidence, as part of an approved release. `stage-release.py` is
  `packages/tala-desktop/scripts/stage-release.py` from the release commit (not in the host checkout; copy it in):
  1. copy the complete set (three installers + `desktop-release.json`) to the host and check it against its manifest;
  2. `python3 stage-release.py stage <set-dir> /var/www/tala-download/desktop` writes the immutable
     `<release>/<commit>/` directory, readable before it appears (an identical retry is accepted; different bytes at
     an existing identity are refused). Check the modes: directories 755, files 644, whatever the operator's umask;
  3. `python3 stage-release.py promote /var/www/tala-download/desktop/<release>/<commit> /var/www/tala-download/desktop
     --base-url https://tala.hiraia.org/download/desktop --expected-latest-sha256 <sha256 of the current pointer, or absent>`
     reads every file back over public HTTPS, then atomically replaces the pointer (already 644 when it lands).
- A failed platform produces no complete set, so the published set stays as it is. Roll back by promoting the previous
  immutable directory (same command, the current pointer's digest). Withdraw entirely by moving the pointer away: the
  section disappears and the files stay.
- nginx serves only `<release>/<40-hex commit>/Tala-<version>-{win-x64.exe,mac-arm64.dmg,mac-x64.dmg}`, each set's
  `desktop-release.json` and the pointer. Everything else under `/download/desktop/` is a 404.

Backups (not automated yet): `sqlite3 /var/lib/tala/tala.db ".backup '/path/tala-$(date +%F).db'"`.

## Teaching packs data

The prebuilt Science packs are data, not code: the release only contains the server rules. The pack library
(`index.json`, and `pack.json` + `review.json` per week and language) and the built files (PPTX, PDFs, slide
previews, per-language `manifest.json`) live in `/var/lib/tala/packs`, owned by `tala`:

    /var/lib/tala/packs/index.json
    /var/lib/tala/packs/science-bow-2026/<packId>/<en|fil>/{pack.json,review.json}
    /var/lib/tala/packs/artifacts/<packId>/<en|fil>/{manifest.json,<files>,previews/thumb-NN.webp}

Install or refresh them from the machine that built the packs:

1. `packages/tala-packs/scripts/stage-for-deploy.sh /tmp/tala-packs.tgz` (copies exactly the served files and
   writes `SHA256SUMS`).
2. Copy the tarball to the host, then as root:
   `mkdir -p /var/lib/tala/packs.new && tar -xzf /tmp/tala-packs.tgz -C /var/lib/tala/packs.new &&
   (cd /var/lib/tala/packs.new && sha256sum -c --quiet SHA256SUMS) && chown -R tala:tala /var/lib/tala/packs.new &&
   rm -rf /var/lib/tala/packs.prev && { [ ! -d /var/lib/tala/packs ] || mv /var/lib/tala/packs /var/lib/tala/packs.prev; } &&
   mv /var/lib/tala/packs.new /var/lib/tala/packs`. The server reads them per request (no restart needed).
3. `TALA_PACKS_LIBRARY_DIR` / `TALA_PACKS_ARTIFACTS_DIR` in `/etc/tala/tala.env` point there (set once).

A file is served only when its bytes match its manifest for the exact reviewed content, so a partial copy shows
"being rebuilt" instead of a broken download. Drafts are hidden from signed-out visitors; in production they are
open to the emails in `TALA_PACK_REVIEWERS`, or to every signed-in account with `TALA_PACK_DRAFT_PREVIEW=signed-in`.
Only a pack a named teacher approved is public. Roll back the data with `mv /var/lib/tala/packs.prev
/var/lib/tala/packs` (after moving the current one aside).

## Mathematics pilot data (six weeks, from `tala-v1-demo.12`)

A second, separate library BESIDE the Science one, so that a Science refresh (which replaces `/var/lib/tala/packs`
wholesale) can never remove it:

    /var/lib/tala/packs-math/index.json
    /var/lib/tala/packs-math/mathematics-bow-2026/<packId>/<en|fil>/{pack.json,review.json}
    /var/lib/tala/packs-math/artifacts/<packId>/<en|fil>/{manifest.json,<files>,previews/thumb-NN.png}
    /var/lib/tala/packs-math/{SHA256SUMS,STAGE-RECORD.json,NOTICES/}

No setting is needed: the server looks for `packs-math` next to the Science root (two levels above
`TALA_PACKS_LIBRARY_DIR`). `TALA_PACKS_MATH_LIBRARY_DIR` and `TALA_PACKS_MATH_ARTIFACTS_DIR` override that. Where the
folder is absent, the Library is Science only, exactly as before the pilot.

1. Stage it on the dev box from the Math owner's verified delivery, extracted into an empty folder (nothing in the
   delivery is executed; the script copies an explicit list of files and compares every hash with the delivery's
   own records):
   `python3 -I packages/tala-server/deploy/math-pilot/stage-math-pilot.py <bundle root> <empty out dir> --bundle-sha256 <hex>`
   then `tar -czf tala-packs-math.tgz -C <out dir> .`
2. Copy the tarball to the host, then as root:
   `mkdir -p /var/lib/tala/packs-math.new && tar -xzf /var/tmp/tala-packs-math.tgz -C /var/lib/tala/packs-math.new &&
   (cd /var/lib/tala/packs-math.new && sha256sum -c --quiet SHA256SUMS) && chown -R tala:tala /var/lib/tala/packs-math.new &&
   { [ ! -d /var/lib/tala/packs-math ] || mv /var/lib/tala/packs-math /var/lib/tala/packs-math.prev; } &&
   mv /var/lib/tala/packs-math.new /var/lib/tala/packs-math`. The server reads it per request (no restart).
3. Take it away again: `mv /var/lib/tala/packs-math /var/lib/tala/packs-math.removed`. The Library is Science only
   at the next request. A release older than `tala-v1-demo.12` ignores the folder.

The same rules as Science apply: every version is a draft until a named teacher approves it, drafts are closed to
signed-out visitors, and a file is served only when its bytes match its manifest. A pilot deck is shown from the
delivery's own checked slide pictures and cannot be copied for editing in Tala; its PowerPoint file can be downloaded.

## Replacing some Filipino editions only (Science overlay)

When revised Filipino editions are ready for part of the library, the next Science library is built FROM THE LIVE ONE,
so English and every edition that is held stay byte-identical:

1. Copy the live library to the dev box and check it against its own `SHA256SUMS` (it is the base).
2. `python3 -I packages/tala-server/deploy/science-overlay/overlay-filipino.py --base <live> --source <revised library>
   --holds <holds.json> --out <empty dir> --source-sha256 <hex> --library-version <date>`. The holds file names every
   pack whose Filipino edition is NOT taken, by reason. The tool refuses to run when a label would change, when a
   taken edition is not whole or does not pair with the live English, or when any file outside the taken Filipino
   folders would differ. It writes `OVERLAY-RECORD.json` (what was taken, what was held, counts before and after).
3. Validate the output with the release code, then install it exactly like a full Science refresh (above):
   `packs.new`, `sha256sum -c`, `chown`, previous library to `packs.prev`. No restart.
4. Roll back: `mv /var/lib/tala/packs /var/lib/tala/packs.rolled-back && mv /var/lib/tala/packs.prev /var/lib/tala/packs`.

A teacher's private copy never depends on the library: after a swap it only says that its original was updated.

