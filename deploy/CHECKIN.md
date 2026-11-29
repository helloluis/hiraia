# Source check-in before release

Preservation does not authorize a deployment, a new model/app version, signing, or
replaying production tests. Keep the product owner's existing approval, regression,
rights, signing, rollback and deployment-lock gates. Never clean someone else's WIP,
push a release tag just to test this gate, or publish weights to make Git complete.

Use an **isolated full checkout** of the reviewed source. A clean stale clone is not
evidence: `checkin_gate.py verify` reads the exact GitHub ref afresh and compares its
peeled commit to HEAD. Dirty tracked/untracked files, hidden index flags, missing refs,
uncommitted work, stale review receipts and source mismatches fail before publication.
Sparse checkouts are not release inputs. Ignored build outputs/private inputs remain
subject to the existing artifact, model and signature verifiers.

## Operator sequence

1. Inventory source/worktrees and relevant deployed inputs with the existing owners.
   Review exact paths for secrets, student/teacher records, licensing and large blobs.
   Keep raw research, credentials, private data and weights out of ordinary Git.
2. Stage **only explicitly reviewed files**, inspect `git diff --cached`, then run:
   `python3 deploy/checkin_gate.py scan --staged --base <review-base-sha>`.
   The built-in scanner detects selected secret formats, restricted paths and large
   blobs; it is not a complete privacy/license assessment. Use the established secret
   scanner and human review too. Review reachable history separately on first import.
3. Run relevant tests, commit the scoped change, and generate an external receipt:

   ```sh
   python3 -B deploy/checkin_gate.py review --base <review-base-sha> \
     --reviewer '<actual reviewer>' --rights-reviewed --triggers-reviewed \
     --test 'python3 -B -m unittest discover -s deploy -p test_checkin*.py' \
     --output /private/release-evidence/source-review.json
   ```

   Add the product's relevant test commands with repeated `--test`. These commands
   actually run; a failed test or a source change refuses the receipt. The evidence
   binds full commit/tree, changed-file hashes, tests, reviewer and workflow inspection.
   Outputs are hashed rather than printed or published. Review flags are attestations,
   not a substitute for doing that review. Do not manufacture an approval in CI.
4. Inspect **effective** branch/tag workflows, protections, webhooks and external build
   connections before the ordinary authorized push. Use a review branch/PR if required.
   The native `main`/`hiraia-unified` workflows build/sign; Tala product tag patterns can
   also run production test fixtures. Do not trigger them for preservation testing.
5. Freshly verify GitHub refs, commits and applicable CI. Set:

   ```sh
   export HIRAIA_RELEASE_REF=refs/heads/<reviewed-release-branch>
   export HIRAIA_CHECKIN_REVIEW=/private/release-evidence/source-review.json
   export HIRAIA_CHECKIN_OUTPUT=/private/release-evidence/new-operation-receipt.json
   export HIRAIA_BUILD_ID=<manual-build-id-or-ci-id>
   python3 -B deploy/checkin_gate.py verify
   ```

   Receipts must be outside the source checkout, use new paths per attempt and never
   overwrite uncertain attempts. A branch moving after preflight fails final verification.
   No tool here automatically commits, pushes, merges, resets, tags or grants permission.
6. Only when separately authorized, invoke the normal guarded build/deploy/publisher.
   After its existing verification, retain the receipt linking source, exact remote ref,
   review digest, build/CI ID and artifact hashes. A local-hash receipt is **not** a claim
   of remote artifact retrieval; preserve the publisher's full readback proof as well.
   Retain manifests and immutable binaries/weights outside expiring CI caches, and test
   restoration by reading actual retained bytes, not only HEAD or upload success.

For raw model/vector publication, `HIRAIA_ARTIFACT_MANIFEST` must point at a reviewed
JSON object with `sourceCommit` and an `artifacts` array containing `name`, `bytes`,
`sha256`, and `retainedAt` for each requested file. This binds the intended input;
the existing publisher still reads every uploaded byte back. A storage path in this
manifest is a claim until retrieval verification exists. Keep license/model cards,
recipes, dependency locks and training provenance alongside the manifest in the proper
private repository. Do not use public Git or new public weights as an archive shortcut.

## Coverage in this core tree

| Entry | Before mutation | Receipt / existing validation |
|---|---|---|
| `packages/mobile/scripts/build-apps.py` (`pnpm apk`) | clean, reviewed exact remote source | complete signed pair hashes, regression/exam/signature/archive checks |
| `build-apk-single.sh`, `sign-apk.sh` | same guard before build/signing material | only the parent complete platform manifest is releasable |
| `packages/desktop/scripts/export-renderer.mjs`, `package.cjs` | same guard; renderer commit must match | existing Windows artifact manifest and native/UI verification; CI receipt |
| `deploy/publish-release-assets.py` | same guard plus manifest source equality; pinned raw assets | S3 full readback, public HEAD, immutable guard, source/artifact receipt |
| `deploy/publish-ota.py` | same guard before keys/bucket; exact artifact ref for promotion | existing signing/runtime/canary/production checks + channel digest receipt |
| `publish-image-packs.py` | same guard + existing image audit | full S3 pack readbacks + receipt |
| `deploy/update.sh` | same guard; **no hard reset or implicit source update** | existing health checks + built manifest/BUILD_ID hashes |
| `deploy/{voice-demo,crm,vps-monitor}/install.sh` | same guard before SSH/mutation | installer smoke checks + local payload hashes (not a full served-file equality claim) |
| `tools/pilot-telemetry/build-server.sh` | same guard before compiling the separate collector | bundle hash + source/build receipt; manual host copy/restart still requires owner approval and full readback |
| native/Windows workflows | full source history and owner-supplied review before private inputs | per-CI source/artifact receipts; existing native gates unchanged |

`checkin.yml` runs only isolated source-gate fixtures on the audit branch/eligible PRs
or explicit dispatch. It does not build a product, access secrets or deploy. Native
dispatch now requires `checkin-review` containing the exact owner-generated JSON.
An automatic native push without that receipt fails **before** restoring signing inputs;
use the reviewed dispatch for an authorized build. No native workflow was run to test this.

Tala desktop/server/web and Android publication, Reader APK/catalog, ARAL Worker,
Quechua and language/listen/voice research deployment paths are separate owned lanes.
Do not claim this core patch covers them; record their exact hook commit and fixture
results in the cross-project audit. Direct raw Gradle/Forge/SSH/Wrangler commands are
not releasable alternatives. One-off historical stage scripts, service runtime launchers,
backup/restore/key-rotation utilities and data pipelines are not source deploy gates;
new deployment entrypoints must use the common contract before any mutation. Inventory
them with owners rather than silently assuming `deploy/update.sh` is the whole system.
The standalone telemetry collector is built separately from the website. Its maintained
build command is guarded, but its documented host copy/service commands remain manual;
no copied host script or running collector was changed by this audit.

The one-time `tools/cdn/upload-pilot-assets.py` migration is retired and refuses execution
before loading credentials: its hard-coded historical APK/weight aliases must not be
republished. `tools/reference-archive/archive.py` and CRM offsite backups preserve private
data/artifacts under their existing archive/restore rules; they are not product deployment
entrypoints. The two dated Dev Diary `stage.sh` files only prepare isolated historical
previews and do not activate a deployment. `packages/web/scripts/build-deployment-map.py`
and `check-deployment-map-touch.cjs` generate/check documentation, not production changes.

## Recovery and legacy artifacts

Do not relabel an older artifact with the current tool SHA. A publisher for retained
historical artifacts must verify the **tool** checkout and the **artifact** source ref
independently with `verify_ref`, keeping original hashes/tag/build evidence. Original
history containing oversized databases may need private immutable bundles plus a
sanitized GitHub snapshot and an explicit mapping. That mapping does not make the old
SHA present on GitHub, and the new-release guard must not pretend otherwise.

If GitHub is unavailable, new source activation stops. Existing separately authorized
recovery to an exact retained previous artifact may use its product-specific offline
hash/identity controls; record that as historical recovery, not a fresh remote check.
Do not use rollback as a route to deploy unreviewed code or restore user databases.
