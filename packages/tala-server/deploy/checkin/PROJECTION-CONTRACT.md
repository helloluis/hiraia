# Projection contract: building Tala web from the reviewed commit

The check-in gate verifies the FULL clean release checkout (exactly the remote tag, owner review). That full tree
cannot be installed frozen: `pnpm-lock.yaml` has no importer for `packages/tala-mobile`, so
`CI=true pnpm install --frozen-lockfile` stops with `ERR_PNPM_OUTDATED_LOCKFILE`. The release is therefore built from an
exact projection of the supported host set of the verified commit. The lock and every dependency stay unchanged:
never use `--no-frozen-lockfile`, and never edit `pnpm-lock.yaml`. `deploy.sh` does this on the host, and
`projection-check.sh` does the same anywhere else.

## 1. The supported host set (exact)

- every file at the repository root (no root folder except those below)
- `patches/` (whole folder)
- `scripts/fix-qvac-win32.mjs` (this file only)
- `packages/tala-core/`, `packages/tala-server/`, `packages/tala-web/`, `packages/brand/` (whole folders)

This is the production host's sparse set for `/opt/tala/repo` as the ledger records it
(`docs/tala/teacher-portal/STATUS.md`, the demo.20 correction). It was not re-read on the host for this change,
which had no host contact. The development worktrees also carry `packages/tala-packs/library/` and `docs/tala/`;
the build does not need them (section 5). The desktop workflow's web build uses the same packages, `patches` and `scripts` in a
cone checkout, with the same frozen install. Defined in `tala_checkin.py` (`HOST_DIRS`, `HOST_FILES`, `in_host_set`).

## 2. How the projection is made and checked

`tala_checkin.py export-projection --commit <c> --dest <new folder> --record <file>`:

- lists the commit with `git ls-tree -r -z --full-tree <c>` and keeps only the host set;
- refuses anything that is not a regular file (100644), an executable (100755) or a link (120000), so submodules
  are refused;
- writes each blob from `git cat-file --batch` into a folder that did not exist before. There is no checkout, no
  filter, no LFS smudge and no line-ending conversion, so the bytes are exactly the commit's;
- then byte-verifies every file: the Git blob id recomputed from disk, plus sha256, size and executable bit, and each
  link's target. Nothing else may be present;
- records the projection's own Git tree id, computed the way `git write-tree` would compute it for an index holding
  only these files.

## 3. Exact commands

Node **v22.23.4** and pnpm **9.15.9** (the root `packageManager` pin), first on `PATH`. In the projection root:

    CI=true pnpm install --frozen-lockfile --filter "@hiraia/tala-web..."
    cd packages/tala-web && NODE_ENV=production pnpm build

On the host, `deploy.sh` then runs `mkdir -p packages/tala-web/.next/cache && chown -R tala:tala
packages/tala-web/.next/cache` and `chmod -R o+rX` on the release.

## 4. Expected outputs and checks

- each step exits 0, and `packages/tala-web/.next/BUILD_ID` exists;
- `check-projection` (and `verify-release` in a deploy) passes: the projection is still byte-identical to the commit,
  and there is no file outside `node_modules/` and `packages/tala-web/.next/` that is not in the commit;
- the lock-integrity record covers `pnpm-lock.yaml`, `node_modules/.pnpm/lock.yaml` and `node_modules/.modules.yaml`;
- the web-build record covers every file of `.next` except `cache/` and `trace*`.

In a deploy, a fresh gate check of the full checkout runs immediately before the export
(`fresh-before-projection.json`) and again before anything is recorded for the switch (`fresh-before-switch.json`).
Either failing stops the run with nothing switched or restarted. The receipt binds `source-manifest.json`,
`build-manifest.json`, `lock-record.json` and both fresh checks; a rollback requires them all to match again.

Run it: `packages/tala-server/deploy/checkin/projection-check.sh <commit> <new folder outside the clone>`. Its fixture
test is in `test_tala_checkin.py`, under `ProjectionContract`.

## 5. Evidence so far: one real run on b11-dev; further real runs belong on b11-002

Commit `b354ab034077e38ebab172baa19d0f22f70e44ec`, 29 Nov 2026, 13:09:53–13:10:19 UTC, Node v22.23.4, pnpm 9.15.9.
The run used the projection functions now in `tala_checkin.py`, unchanged:

- projection tree `2e0bad2b06f7a1dc1ab746e87f2122988ca04f6e`: 957 files, 51,765,220 bytes;
- the tree-id code reproduced Git's own id for the whole commit (`79f55f88…`) and for `packages/tala-web` (`b23de794…`);
- export plus byte check: 0.5 s;
- frozen install: exit 0 in 1.5 s (445 packages resolved, all reused, 0 downloaded);
- `next build`: exit 0 in 24.2 s (22 static pages);
- afterwards: no file outside `node_modules` and `.next`, and the projection was still byte-identical;
- `pnpm-lock.yaml` sha256 `561eb926…`; web build record of 299 files.

Logs: `/home/b11/tala-takeover-20261125/checkin-gate/real-build-20261129T130953Z/` on b11-dev.
