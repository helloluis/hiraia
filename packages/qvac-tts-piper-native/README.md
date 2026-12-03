# qvac-tts-piper-native

Native runner for the `qvac-tts-piper` plugin's `native/plugin` entry. It runs a Piper-format VITS
voice with the ONNX Runtime C API on libuv worker threads, so the QVAC worker's JavaScript thread
stays free while an utterance is synthesized, and it can interrupt the run in flight
(`RunOptionsSetTerminate`).

`native/binding.cc` is derived from Hiraia Reader's `packages/qvac-reader-vits/native/binding.cc`
(MIT), which has run the same two Hiraia voices in the Reader app since its 0.5.0 release. Changes
here: the three inference scales are passed with each request instead of being fixed, token ids
are bounded by the caller's symbol table, and the module name.

The addon does not contain ONNX Runtime. The application passes the shared library it already
ships (`runtimeLibrary`, for example `"libonnxruntime.so"`), and the addon loads it at run time.
Build against the ONNX Runtime headers of that library's version.

## Build

Needs CMake 3.25 or newer, Ninja, `cmake-bare` 1.14.1 and the Bare headers for the Bare version
inside the target app (`bare-headers`), both from npm.

```sh
cmake -S . -B build -G Ninja -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_PREFIX_PATH=<deps>/node_modules -DPIPER_CMAKE_BARE=<deps>/node_modules \
  -DPIPER_BARE_HEADERS=<deps>/node_modules/bare-headers/include \
  -DPIPER_ORT_HEADERS=<onnxruntime headers>
cmake --build build && cmake --install build --prefix prebuilds
```

For Android add the NDK toolchain and, for a library that will be loaded inside an app, the app's
own Bare library so every symbol is checked at link time:

```sh
  -DCMAKE_TOOLCHAIN_FILE=$ANDROID_HOME/ndk/<version>/build/cmake/android.toolchain.cmake \
  -DANDROID_ABI=arm64-v8a -DANDROID_PLATFORM=android-29 -DANDROID_STL=c++_shared \
  -DCMAKE_FIND_ROOT_PATH_MODE_PACKAGE=BOTH \
  -DPIPER_BARE_KIT_LIB=<react-native-bare-kit>/android/libs/bare-kit/jni/arm64-v8a/libbare-kit.so
```

Without `PIPER_BARE_KIT_LIB` the Android build leaves the Bare symbols unresolved, which suits a
standalone `bare` executable (it exports them) and is how the emulator checks were run.

Build outputs go to `prebuilds/<platform>-<arch>/`, which is not kept in Git.

## Interface

`load(modelPath, runtimeLibrary)` resolves to a handle. `synthesize(handle, requestId, ids,
noiseScale, lengthScale, noiseW)` resolves to a `Float32Array` waveform (empty when cancelled).
`cancel(handle, requestId)` returns whether a run was interrupted. `unload(handle)` releases the
session. Sessions use two intra-op threads, one inter-op thread and full graph optimisation.
A request holds at most 4096 ids. One request per model runs at a time; the plugin queues or
refuses the rest, and it calls `unload` only after the running request has returned.
