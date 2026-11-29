# Hiraia Science 0.5.1 code 54 — source preservation

This branch preserves reviewed code from the released Android/ChromeOS application
and its November 24 website publication. It is a **code-only snapshot**, not a new
release, a complete build checkout, or a replacement for the original Git history.
Do not deploy directly from this branch. No product version or deployment changed
when this snapshot was made.

The original app commit is `baeb9fe251797e7cc3c2e6ed517de690e5347719`.
The original website history ends at
`712b1483fcaeab92ebddfd36906543efaa0be35d`, including the release metadata commit
`db18d36d1287cb5e9d493a13e5a41cfb024ec9ab` and operations commit
`a5a4ddb0b2e38a9a34a86f7c5822030d4b926480`.
Every copied file retains its exact original bytes and executable mode;
[PRESERVATION.json](PRESERVATION.json) maps its path, Git blob and SHA-256 to its
original source commit. The projection has a new, independent Git identity.

The later November 27 homepage file-size change belongs to its separate owner and
is not included here. Mac work in progress is also outside this snapshot. The
separate cross-project audit has measured that remaining preservation gap; an
online build runner alone is not evidence that the Mac source is backed up.

## Published artifacts

Both APKs are version **0.5.1 / versionCode 54**. These are the existing released
files, independently downloaded and hashed again on November 29:

| Platform | Bytes | SHA-256 |
| --- | ---: | --- |
| [Android](https://assets.hiraia.org/models/hiraia-v0p5p1.apk) | 410807071 | `0ec1821c18973cc92413e7b1c066d3b10c1f796de30942ac73ab3db0e6e3b216` |
| [ChromeOS](https://assets.hiraia.org/models/hiraia-v0p5p1-chromeos.apk) | 496466472 | `4c4c96bbc662b43697fba7228802946cf6be905205306c4c357f2a3fb8f0c1b6` |

The signing-certificate SHA-256 is
`40d750d5576cb59c311c7ba713403e065b934967d7a7d1bc80652e1167a20c35`.
Historical acceptance and physical-device limits are recorded in
[the release report](docs/RELEASE-0.5.1-code54.md). No application tests or builds
were repeated for this source-preservation operation.

## Exact-history recovery

The established private `hiraia-archive` R2 bucket contains snapshot
`20261129T121146Z-99725413eddb`:

- Manifest SHA-256: `57299e0e84a7bdce602a891eb15dc4ff9e349fa4760947b8071069d01d7112ca`
- Trusted receipt SHA-256: `779657652c86c475395ff4963576db743477e5982a062e40f75ac7865987c179`

Independent verification and a retained full restore passed for all 23 files
(158,934,042 bytes). Importing those restored bundles into a fresh public-history
clone recovered both exact commit IDs above and passed strict Git object checking.

The private snapshot contains the original incremental app bundle, the exact
New User label delta, the exact website-history bundle, source/build-input
manifests, formal-gate evidence and signed-release/native-acceptance/publication
receipts. Its original history includes four generated card-database blobs larger
than 100 MiB. Those blobs and their history do not belong to this public projection.

Use the existing reference-archive tool and authorized **read-only** credentials to
restore that snapshot into a fresh directory, passing the trusted receipt hash.
The snapshot also retains the exact archive tool and its runbook. Never place
credentials in Git or in the restore selection.

The bundles are incremental. Recovery requires public prerequisite history from
`https://github.com/helloluis/hiraia`, pinned at main commit
`303b22803ff097e0b9de0b6d8737a7f1477dc9ee`. In an isolated recovery repository:

1. Fetch that public history and verify the pinned commit and bundle prerequisites.
2. Import `app-original/science-source.bundle`, then
   `app-new-user/source16.bundle`, then
   `website-history/science-website-history.bundle` from the restored directory.
3. Verify the recovered app and website commit IDs against those above. Use the
   restored `history-manifest/original-history-manifest.json` for exact bundle
   SHA-256 values and prerequisite relationships.
4. Restore ignored build inputs only from their recorded, authorized sources and
   verify every recorded hash. Source history alone does not provide signing keys,
   external model weights, toolchains or all ignored inputs.

The snapshot is not a standalone backup of every public ancestor or every ignored
build input. Public archive access is disabled and both archive prefixes have
enabled indefinite retention. Those policies can be removed by an administrator;
they are not a claim of protection from an account administrator.

## Build and release entrypoints

For a future authorized build, reconstruct the exact original checkout first and
follow [packages/mobile/BUILD.md](packages/mobile/BUILD.md). Its `pnpm apk` workflow
and `packages/mobile/scripts/build-apps.py` enforce the applicable source/content
and platform gates. The release used the recorded isolated b11-002 build, then the
established signing and native-acceptance path on b11-dev; it was not a GitHub Actions
build. Preserve the release's versioned assets and rollback receipts.

Asset publication uses `deploy/publish-release-assets.py`; OTA uses
`deploy/publish-ota.py`. The exact historical website activation and rollback
procedures are in [deploy/code54-20261124/README.md](deploy/code54-20261124/README.md).
Those historical scripts are evidence, not authorization to run against today's
website. Reinspect current ownership, runtime and deployment instructions first.

Generated assets, databases, model/media/corpus/vendor payloads, private data,
credentials and workflow activation files are intentionally omitted. Original
notices and [licensing terms](LICENSE.md) are retained; this preservation operation
makes no new license grant. Common check-in hooks and CI policy belong to the
cross-project coordinator and are not changed by this branch.
