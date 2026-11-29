# Tala Android dependency projection — 30 November 2026

The standard Android candidate can install its declared dependencies without
changing Hiraia's root lock. The release owner approved this route in bridge
`a025702e887349c9a594ff836a64fef4`, refined by
`d9637070161540b9a0b9f5d1a4158abe`. This is dependency/build preparation, not an
APK, release receipt, native runtime result or publication approval.

## Inputs and owner boundary

`packages/tala-mobile/build-workspace/` contains exactly four install metadata
files: `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `.npmrc`. They become
the **root** metadata of a temporary projection, retaining the normal
`packages/...` layout. Do not run an install in that source subdirectory: the
workspace paths describe the projection. There are six package importers:

- tala-mobile and its no-dependency tala-offline module;
- tala-core, tala-web, tala-server and brand.

The Tala web/server manifests are needed for the reader builder's existing,
declared web tooling. All six manifests stay byte-identical to source. No Hiraia
mobile/desktop/server/shared importer is present. The root is private, pins
`pnpm@9.15.9`, and copies the existing `compact-encoding: 3.1.0` override.

The release owner alone adapts `deploy-kit build-apk`. The proposed projection
copies the six package source trees, `packages/tala-desktop/scripts/` and
`tsconfig.base.json`; its receipt must record each destination's source path and
hash, including the four root metadata replacements. It must verify the complete
reviewed checkout first and bind this projection to that same commit. No gate
runtime, deploy-kit, workflow, signing configuration or root lock changes are in
this patch. Do not treat these files as an already-active build route.

## Resolution audit

The mini lock was seeded from root lock
`561eb926163ec08bcd719ec14cd98c01d6be5caaa890d3293022fd1dcb92ff45`, then pruned and
completed using pnpm 9.15.9 `install --lockfile-only --ignore-scripts
--no-frozen-lockfile`. Its SHA-256 is
`b7146d28e36abd584badb6e07d53265a5ffeb9ccbc572eb43bf016595d590405` (558,092 bytes).
Root metadata and all source manifests were preserved.

- 1,237 shared package entries: zero changed versions, integrity hashes or metadata.
- The combined web/server/core closure has 266 packages/snapshots: zero added or
  missing nodes, changed versions/integrities, or changed dependency edges.
- 120 newly resolved packages all belong to the mobile closure and are reachable
  from its nine already-declared entries missing in the root importer. The JSON
  evidence lists every new package, integrity and originating declared entry.
- 20 shared snapshot dependency/peer edges changed, all mobile-only. The evidence
  lists each old/new edge. These include Expo's Tala React 19.1 context and bare
  dependencies required by the newly declared entries; they are not reported as
  zero changes.
- 289 snapshots change only the optional flag after pruning. Five are in the web
  closure (sharp, its colour helper and Playwright). All 289 remain installed in
  the frozen Linux install. The actual store has 1,297 packages; 107 other
  platform/optional branches are skipped, reconciling to 1,404 lock snapshots.

pnpm reports two peer warnings: an optional Expo branch's react-dom 19.2.7 expects
React 19.2.7, and @types/react-dom 19.2.3 expects @types/react 19.2. Both are installed,
but neither enters the exported runtimes. The offline WebView reader deliberately
uses **React and React DOM 19.1.0**, verified from esbuild's emitted input graph.
The native Hermes source map has 737 sources and **no react-dom, DOM types, QVAC or
local-model engine**. It includes the standard online-only AI stub. Types packages
are build-time only. Existing deprecation warnings are retained in the raw log.

## Executed proof

On Linux x64, Node 22.23.4 and pnpm 9.15.9, in a fresh `/tmp` projection outside any
repository and with no ancestor `node_modules`, `NODE_PATH` or borrowed dependency
symlink:

1. Frozen install passed; lock SHA-256 stayed byte-identical. The six manifests
   and all 1,146 mapped input files remained unchanged after the full proof.
2. `node packages/tala-desktop/scripts/build-offline.cjs android` passed. Reader
   JavaScript: 627,635 bytes, SHA-256
   `006ab2c5ad5d11a3721eeaadf335cb9107d678214c597aee169464f4030ac05b`.
   Existing tools resolved inside the projection: tsx 4.22.4, its esbuild 0.28.0,
   postcss 8.5.15, tailwindcss 3.4.19 and autoprefixer 10.5.0. An instrumented repeat
   retained the actual input graph and produced identical JavaScript bytes.
3. From tala-mobile, `pnpm exec expo export --platform android --max-workers 1
   --source-maps` passed, followed by the unchanged `scripts/check-budget.mjs`.
   Hermes: 2,011,268 bytes, SHA-256
   `49752dd8758dec40ac9f2008d745365bea350d668fe9afe00f14d9ec8af31318`;
   images: 39,238 bytes; one Fraunces font. Source maps were diagnostic only and
   are not candidate shipping files.

Full comparison, new-package list, edge changes, export hashes and log receipts:
[android-build-workspace-20261130.json](evidence/android-build-workspace-20261130.json).
Raw logs, comparison scripts and all path-to-source hashes accompany the external
handoff. This proof neither invokes `build-demo.sh` nor performs Expo prebuild,
Gradle, signing, tag dispatch or deployment. Android installation, encryption and
cold offline behavior remain pending the release owner's actual candidate build
and native tests. Standard identity stays `com.hiraia.tala.next`, demo.2/code 2,
with the existing key retained solely on b11-dev.
