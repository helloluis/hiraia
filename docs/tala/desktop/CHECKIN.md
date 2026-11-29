# Desktop source preservation gate

This is a next-release integration candidate. It is not active on the published
demo.21 host or the 0.1.0 previews. No new product tag, native build or deployment
was run to develop it. The separately requested offline-materials work is outside
this patch.

The shared coordinator owns `deploy/checkin_gate.py`, its fixture and policy.
This lane only copies those files and supplies desktop adapters. The canonical
repository is the public `https://github.com/helloluis/hiraia`.

Reviewed common versions:

| File | SHA-256 |
| --- | --- |
| `deploy/checkin_gate.py` | `eddf0a48f15dc02507e1a6d7a1d914f5d0b0bdd0321db0ca991b017c7ebda285` |
| `deploy/test_checkin_gate.py` | `7b26a966c8bb17aa480b5ff8571888f4759a3f3e1d9d447e4a4ad148e4d54cff` |
| `deploy/checkin-policy.json` | `23ccea0987ffe10478f6fa26b2a26ee4380530a6407c888c9eca1012349d5ba7` |

## Before a future build

Use a full isolated checkout. Dirty tracked/untracked source, sparse/skip-worktree
and assume-unchanged files fail closed, even when outside the desktop package.
Keep review files and operation receipts outside the checkout. Review the exact
final commit after integration, including privacy/rights and workflow triggers.
Do not substitute a successful scan for that review.

Example review command (the named owner fills real values after reviewing):

```sh
python3 deploy/checkin_gate.py review --base FULL_BASE_SHA \
  --reviewer 'REVIEWING_OWNER' --rights-reviewed --triggers-reviewed \
  --test 'python3 deploy/test_checkin_gate.py' \
  --test 'python3 -m unittest discover -s packages/tala-desktop/test -p test_*.py' \
  --test 'node --test packages/tala-desktop/test/checkin.test.cjs packages/tala-desktop/test/collect.test.cjs packages/tala-desktop/test/workflow.test.cjs' \
  --output /outside/source-review.json
```

Use a shell-quoted interpreter path inside `--test` if it contains spaces or
backslashes. These flags record an actual named review; CI never supplies them.
The review receipt binds commit, tree, changed-file bytes, tests and base.
Push only through the approved owner/coordinator after trigger inspection.

The release owner includes the full JSON receipt in the annotation of an already
authorized future product tag, between these exact lines:

```text
HIRAIA-CHECKIN-REVIEW-BEGIN
{the actual external source-review JSON}
HIRAIA-CHECKIN-REVIEW-END
```

An ordinary preservation branch push creates no desktop run. A product tag remains
a separate release decision. Lightweight tags, absent/duplicate markers, a locally
changed annotation or wrong source stop before dependency installation. CI fetches
full history, compares the annotation's tag object with the fresh remote tag, and
extracts the review to `RUNNER_TEMP`. Canonical UTF-8/LF JSON avoids different review
hashes on Windows and Mac. It does not add or change approval/test fields.

For an approved local build, set `HIRAIA_RELEASE_REF` to the exact full remote ref,
`HIRAIA_CHECKIN_REVIEW` to the external review file and `HIRAIA_CHECKIN_OUTPUT` to a
new external evidence directory, then use the existing `npm run build` commands.
Python must be on PATH (`python` on Windows, `python3` elsewhere, or `PYTHON`).
The wrapper checks before metadata writes and loads the builder only after success.
The builder's `beforePack` hook rechecks source; direct use of the configured
electron-builder CLI is refused. Do not replace the configuration to evade it.

The completion receipt rechecks the clean source and live remote ref, and hashes
the installer and its manifest. It says packaging succeeded, not that native tests
passed. The existing native checks still run afterwards. Collection requires every
platform's matching source/build receipt, artifact digest and native test evidence;
its own receipt describes the complete set. No latest pointer is changed by CI.

## Temporary local-web test workspace

The full monorepo has an existing Tala mobile manifest/root-lock mismatch. A full
root frozen install was already broken at demo.20; this patch does not change that
lock or claim it passes. The authoritative source and native builder remain in a
full reviewed checkout.

Only the web/server test fixture is exported to `RUNNER_TEMP/tala-desktop-web` from
the same Git commit: root package/lock/workspace/npm/TypeScript configuration,
optional patches, the existing Windows postinstall script, `packages/brand`, Tala core/server/web and
desktop test seeds. It contains no production `.env`, database or teaching-library
copy. `git archive` supplies original bytes, including LF curriculum packs. Before
each feature/production driver uses it, the adapter verifies its commit/tree, exact
file list, SHA-256 and original Git blob hashes. It rejects modified locks, forged
snapshot receipts, another commit, symlinks escaping the snapshot and Next env files.

The unchanged frozen install and Next build run in this fixture workspace. Test
seed imports use it too. The package's application source, native build metadata,
source gate, Electron process and native evidence remain attached to the full
checkout. No account, network, AI or cleanup bounds are broadened. The existing
production step still requires its dedicated tag and successful isolated native
checks first; this patch does not authorize such a tag.

## Publication and historical artifacts

The next gated publisher must run from a **full reviewed tool checkout**, with
`HIRAIA_RELEASE_REF` and `HIRAIA_CHECKIN_REVIEW` for that tool commit. The standalone
script copied to today's sparse production host cannot meet this requirement.
The release owner must prepare the full checkout route before adopting the tool;
this candidate does not modify the live host or deployment kit.

Both commands require a fresh external `--receipt` path:

```sh
python3 packages/tala-desktop/scripts/stage-release.py stage \
  /retained/complete-set /approved/download/root --receipt /outside/stage.json
python3 packages/tala-desktop/scripts/stage-release.py promote \
  /approved/download/root/RELEASE/SOURCE_SHA /approved/download/root \
  --base-url https://tala.hiraia.org/download/desktop \
  --expected-latest-sha256 REVIEWED_POINTER_SHA --receipt /outside/promote.json
```

The tool independently checks the immutable set's `refs/tags/<release>` at its
`sourceCommit` against the canonical repository. It does **not** require an older
artifact's commit to equal the newer publisher's commit. A historical set needs its
own retained native evidence and approval; source preservation adds no release
authorization and does not reconstruct older build receipts.

The existing publisher checks all local bytes and reads back all three installers
and the original manifest over ordinary verified HTTPS. Its exact URL/size/hash
results enter the receipt, without a duplicate generic urllib request. Immediately
before pointer replacement it rechecks tool and artifact source refs. CAS, complete-set
validation, lock, immutable directories and 0755/0644 modes remain intact. Rollback
uses the same guarded promotion on the previous immutable complete set.

An operation writes an append-only preflight before mutation and a completion receipt
after fresh verification. A failure after mutation can leave a staged set or changed
pointer without a completion receipt. Inspect the preflight, destination and pointer
before any retry; do not interpret the missing completion receipt as proof no write
happened. A failure before the pointer swap leaves the previous pointer intact.
The receipt hashes the local pointer; independent public-pointer/page readback is
still the release owner's final verification.

## Evidence, limits and recovery

Local Linux verification: 12 common fixtures, 19 Python desktop/publication tests and
18 Node tests. The publisher's four existing tests include a real loopback TLS
server, controlled failed read-back, atomic rollback and private-umask permissions.
Adapter tests use temporary local bare Git remotes and visibly synthetic installer
bytes. No external repository mutations, native packaging, installation or production
requests occurred in these fixture tests. New workflow/Windows/macOS execution is
unverified until the next separately authorized product build.

Existing proven runs stay distinct: 46141524544 (first complete set), 46142209678
(published production-check set), 46142841866 (controlled missing-platform failure)
and 46237956731 (demo.21 automatic build, not promoted). The published installers
remain at the permanent URLs in PUBLICATION-20261129.md. Actions artifacts still expire
after three days; a passing run does not prove durable retention.

Raw successful/failure CI logs and evidence, especially production receipts with
synthetic identities, must be reviewed and retained in existing authorized private
storage by the release owner. Record archive URLs/paths, sizes, SHA-256 and independent
read-back. Do not claim a pending archive complete, upload credentials or private
teacher data, or introduce a new public mirror. A preservation request for the current
demo.21 artifacts and four run logs is pending with that owner.

If this gate rejects a future release, preserve its source/receipts and diagnose the
specific failure. Do not disable the hook, rewrite the tag, swap accounts or deploy
from a sparse copy. Existing published installers and their latest pointer are unaffected.

## Workflow context correction (29 November 2026)

GitHub rejected the pushed `5fc9f50` workflow before scheduling a runner: run
`46263148719` has zero jobs. `runner.temp` was used in both jobs' `env` blocks,
where GitHub does not expose the runner context. The earlier parsed-YAML/string
tests did not validate context availability and were insufficient.

Each job now sets its external review/receipt paths in its first Bash step using
`RUNNER_TEMP` and `GITHUB_ENV`; native also sets the temporary web-fixture path.
The step works before checkout (`working-directory: .`). The full checkout,
explicit owner review, historical source checks, tag triggers and all native gates
are unchanged. Job-level `HIRAIA_RELEASE_REF` still uses the allowed GitHub context.

Verify the workflow with the actual context-aware validator, not only text checks:

```sh
python3 packages/tala-desktop/test/check-workflow.py --actionlint /verified/actionlint
```

The measured tool is official [actionlint v1.7.12](https://github.com/rhysd/actionlint/releases/tag/v1.7.12),
Linux amd64 archive SHA-256 `8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8`,
checked against that release's checksum file. Binary SHA-256:
`c872d6db8c6bf83a8eaa704fc93999f027d55dffbc63b8a6abdccb47df5f4cd4`.
The valid workflow passes, and injecting `runner.temp` back into either job's env
fails with an expression-context diagnostic. Shellcheck and pyflakes are not part
of this result. [GitHub's context table](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#context-availability)
documents the distinction between job-level env and step execution.

Node fixtures now extract the two bounded job blocks and execute each initializer in an empty
temporary working directory, checking exact environment-file values including spaces.
19/19 Node tests passed with the existing locked desktop dependencies installed.
A missing Playwright dependency in an operator's uninstalled checkout remains a
prerequisite failure of the old Linux preflight test, not evidence about this fix.
The first manual lint command used the package directory with a root-relative YAML
path and failed to find it; the recorded validator resolves its path from its own
file and passes. No native build, product tag or deployment was run for this correction.

The release owner pushed `9843d1429` as an ordinary fast-forward; GitHub produced
no workflow-file-issue run or native run. Common-gate fresh remote verification of
that exact source passed here. Owner review also identified the new test's undeclared
`js-yaml` import. A separate follow-up removes it, with no dependency/lock change.
The bounded Node extraction is explicitly not a general YAML parser; actionlint
remains the actual structural/context validation. `workflow.test.cjs` runs in CI's
`npm test`; actionlint is the separate source-owner pre-push command above.
