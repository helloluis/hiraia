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
and puts back the previous release if the new one is unhealthy. Until the host is switched over (activation, below),
it still has the pre-gate copy at `/opt/tala/deploy.sh`.

The APK and its manifest live in `/var/www/tala-download/` (outside the service state directory, whose mode systemd
resets to 0750 on every start, which nginx cannot traverse); the `/download` page reads the manifest at request
time and nginx serves the file. Publish them with `publish-apk` (below), not by hand.

## Check-in gate (fail-closed; the host is not switched over yet)

`deploy.sh`, its rollback and the Android publication (`checkin/tala_checkin.py`) stage, switch, restart or publish
nothing until the shared check-in gate has passed: `deploy/checkin_gate.py` (frozen v2, sha256 `eddf0a48…`, pinned
in `checkin/tala_checkin.py`) with `deploy/checkin-policy.json` (`https://github.com/helloluis/hiraia`), on a FULL
clean release checkout that is exactly the remote ref in `HIRAIA_RELEASE_REF` and matches the owner's review in
`HIRAIA_CHECKIN_REVIEW`. Refused, with nothing changed: a copied script (outside a Git checkout); a sparse checkout or
skip-worktree flags; any tracked or untracked change; a review of other source or kept inside a checkout; a ref other
than the tag being deployed; a remote tag that moved; any other gate. Evidence: `/var/lib/tala-release/receipts/
<tag>/<UTC stamp>/` (each file created once, never replaced). Tests (sandboxed, no network):
`python3 -I -B packages/tala-server/deploy/checkin/test_tala_checkin.py`.

**Activation prerequisite (its own approved window; NOT done).** The host deploys today with the copied
`/opt/tala/deploy.sh` from the sparse partial clone `/opt/tala/repo`, and the gate refuses both. Before the first
gated release:
1. a full clean clone used only for releases, e.g. `GIT_LFS_SKIP_SMUDGE=1 git clone --filter=blob:none
   https://github.com/helloluis/hiraia /opt/tala/release-checkout` (blob-less is fine, sparse is not; no local
   edits; no `url.*.insteadOf` in any Git config on the host, because the gate's remote check follows URL rewrites).
   Measure its size on the rehearsal VM first;
2. `install -d -m 700 /var/lib/tala-release /var/lib/tala-release/reviews` (root, outside every checkout);
3. replace `/opt/tala/deploy.sh` with a stub that refuses and names the checkout; point the release-window scripts at
   `<checkout>/packages/tala-server/deploy/deploy.sh`;
4. rehearse on the rehearsal VM: a real `pnpm install` + `pnpm build` leaves `git status` clean, and the build
   manifest is unchanged after the server has run (only `.next/cache` may change).

Releases deployed before activation (up to `tala-v1-demo.21`) are sparse worktrees without a receipt, so the gated
rollback refuses them. The first gated release is the first rollback target; until then only the automatic put-back
inside a failing run returns to the pre-gate release that was live.

**Review** (the release's owner, before the window, on a full clean checkout at the tag; it runs the named tests,
scans the changed files for secrets, large blobs and restricted types, and records the rights/privacy and
workflow-trigger review; copy the JSON to `/var/lib/tala-release/reviews/`):

    python3 -I deploy/checkin_gate.py review --base <previous release tag> --reviewer "<name>" \
      --test "python3 -I -B packages/tala-server/deploy/checkin/test_tala_checkin.py" --test "<other tests>" \
      --rights-reviewed --triggers-reviewed --output <outside the checkout>/<tag>.json

**Deploy** (root on the host):

    git -C /opt/tala/release-checkout fetch --force origin refs/tags/<tag>:refs/tags/<tag>
    git -C /opt/tala/release-checkout checkout --detach refs/tags/<tag>
    HIRAIA_RELEASE_REF=refs/tags/<tag> HIRAIA_CHECKIN_REVIEW=/var/lib/tala-release/reviews/<tag>.json \
      /opt/tala/release-checkout/packages/tala-server/deploy/deploy.sh <tag>

Order: gate on the checkout → worktree `/opt/tala/releases/<tag>` of it → gate on the worktree → build → gate again
(the build changed no source) + build manifest → switch, restart, health → `receipt.json`. The live tag is never
rebuilt in place. If the new release is unhealthy or its receipt fails, the release that was live at preflight is
put back only when it is unchanged since preflight (`recovery.json`); otherwise it is left for a human.

**Roll back** to a retained release, without building:
`HIRAIA_RELEASE_REF=<the checkout's exact ref> HIRAIA_CHECKIN_REVIEW=<its review> <checkout>/packages/tala-server/
deploy/deploy.sh --rollback <tag> --recovery-receipt /var/lib/tala-release/receipts/<tag>/<stamp>/receipt.json`.
The receipt must be that release's own deploy receipt, and the release must still be exactly its commit and tree,
clean, with a byte-identical build. There is no exception for new source.

**Android publication:**
1. Build under the gate, from a full clean checkout at the release ref (the build itself:
   `packages/tala-mobile/DEMO-APK.md`): `python3 -I deploy/checkin_gate.py verify --expected-commit <HEAD> --output
   <out>/preflight.json`; build; then `python3 -I deploy/checkin_gate.py finish --preflight <out>/preflight.json
   --output <out>/build-receipt.json --artifact /tmp/tala-apk/tala.apk --artifact /tmp/tala-apk/tala-apk.json
   --operation "tala-android-build <version>" --verification "<apksigner + zipalign results>"`.
2. Publish on the host: `python3 -I -B <checkout>/packages/tala-server/deploy/checkin/tala_checkin.py publish-apk
   --apk <tala.apk> --manifest <tala-apk.json> --build-receipt <build-receipt.json>`. It checks the tooling checkout
   (gate), the APK's source commit against its remote ref (a historic artifact), both files against the build
   receipt and the manifest against the APK; keeps the pair in `/var/lib/tala-release/apk/<sha256>.<sha256>/`;
   replaces both files atomically (APK first); reads both back over HTTPS; writes the receipt. A failed read-back
   puts the previous pair back (`recovery.json`).
3. Roll back: `… tala_checkin.py rollback-apk --recovery-receipt <an earlier publication receipt>` republishes the
   retained pair only when it is byte-identical to that receipt.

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

