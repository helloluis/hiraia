# Android profile reload and Reanimated native lifetime

The profile selector reloads the React host when a different student is chosen.
During native testing on 2026-11-23, creating a second profile after voice playback
crashed in `NativeProxy::performOperations` after `invalidateCpp` had destroyed its
state. The crash was a native SIGSEGV, separate from host memory pressure and from
Android System UI errors.

`patches/react-native-reanimated@4.1.7.patch` backports the lifetime guard from
[upstream PR 10661](https://github.com/software-mansion/react-native-reanimated/pull/10661)
to the Java implementation used by this Expo / React Native version. The dependency
and lockfile pin the patch. Upgrading to an incompatible Reanimated minor is not
part of this fix.

The guard excludes native destruction while a callback is active. Invalidation
stops admitting new callbacks before waiting for active readers. UI callbacks use
`tryLock` so they cannot wait on a teardown thread that needs the worklet runtime
lock. The JNI method names, animation callbacks, and event callbacks all route
through that guard; the NodesManager call sites retain a local proxy reference.

`node --test scripts/reanimated-teardown.test.mjs` compiles and tests the actual
installed guard. It checks concurrent destruction, reader lifetime, nonblocking UI
callbacks, reentrancy, exceptions, and repeated races. The canonical paired APK
build runs this test and includes the patch files in its source digest.

The release script also regenerates React Native autolinking. Its default cache
does not watch the workspace's root `pnpm-lock.yaml`; after installing a pnpm patch
it otherwise retains a nonexistent old native package path. When recovering an
existing build tree, also discard that tree's obsolete app CMake cache. Do not
reuse another worktree's generated native outputs.

Prefab 2.1.0 also treats a positional package path containing `=` as an option.
pnpm's `patch_hash=...` directory triggers this when AGP stages a native dependency
under Reanimated's default build directory. `native-build-paths.init.gradle` moves
generated outputs of such packages under this checkout's Android build directory.
It leaves dependency resolution, the pinned source patch, and package contents
unchanged. The same Prefab command with the same inputs succeeds through a path
without `=`, isolating this failure from the native lifetime fix.

The output root is passed explicitly as `hiraia.nativeBuildRoot`: an included
Gradle plugin build can itself live inside a patched package, so its own
`rootProject.buildDirectory` is not a safe fallback. Each relocated project gets
a source-path-derived suffix to separate included builds and patch revisions.

These checks do not replace native testing. A release candidate must also survive
repeated existing/new/Guest profile transitions and cold starts, including a warm
reload after both voice models have played. Preserve profile data and verify HOME
resume separately from a process restart. Record the exact tested APK hash and
Android device or emulator configuration with the native evidence.

The next native run survived both voices, an active-speech/new-profile reload,
and fourteen repeated warm switches, but exposed a separate Expo 3.0.30 leak.
Each destroyed AppContext left its `expo.modules.AsyncFunctionQueue` HandlerThread
running. Cancelling its coroutine scope does not terminate the underlying looper.
The queue count grew once per reload even though AppContext destruction was logged.
That APK was rejected and its evidence retained.

`patches/expo-modules-core@3.0.30.patch` retains the owned HandlerThread and calls
Android's `quitSafely()` in the context cleanup's `finally` block. Existing module
cleanup, coroutine cancellation and runtime deallocation keep their order. Teardown
does not join or block waiting for the queue thread. Both native dependency patches
are explicit runtime-fingerprint inputs as well as release source-digest inputs.

Native acceptance must count live AsyncFunctionQueue threads after each settled
profile transition, in addition to checking the selected name, same process on warm
reload, crash/ANR logs and cold selector. The rebuilt app must return to one queue
thread; retaining one additional thread per reload is a failure even without a crash.

Further reload stress exposed SQLite connections accumulating without bound.
`expo-sqlite@16.0.10` returned its mutable cache after clearing it, leaving
`OnDestroy` no connections to close. The pinned patch snapshots that list and
keeps one failed close from preventing cleanup of the remaining connections.
`sqlite-teardown.test.py` executes the installed Kotlin cache/teardown blocks;
native QA must also count the actual connections after every settled switch.

SDK54 can select a published Expo SQLite AAR instead of compiling installed
sources. One candidate passed the source test and had the new fingerprint but
still contained the original teardown in its DEX; it was rejected before native
testing. `expo.autolinking.android.buildFromSource` explicitly selects patched
Core and SQLite sources. `patched-expo-modules.init.gradle` verifies the actual
Gradle project paths against Node resolution and rejects a prebuilt fallback.
This follows Expo's documented [precompiled-module configuration](https://docs.expo.dev/guides/prebuilt-expo-modules/).
Retain independent compiled-APK inspection as well as source and runtime tests.
