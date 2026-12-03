# qvac-tts-piper

A QVAC SDK plugin that runs Piper-family voices (VITS acoustic models exported to ONNX) inside
the QVAC worker and serves them through the SDK's own speech calls:

```ts
import { loadModel, textToSpeech, unloadModel } from '@qvac/sdk';

const modelId = await loadModel({
  modelSrc: '/path/to/voice.onnx',
  modelType: 'tts-piper',
  modelConfig: { configSrc: '/path/to/voice.onnx.json' },
});
const { buffer } = textToSpeech({ modelId, text: 'aŋ tˈubiɡ', inputType: 'phonemes', stream: false });
const pcm = Int16Array.from(await buffer); // mono 16-bit PCM at the voice's sample rate
await unloadModel({ modelId });
```

## Why it exists

QVAC's first speech addon ran Piper voices. Releases from February 2026 replaced Piper with
other engines, and QVAC later retired ONNX in favour of GGML, so a current SDK cannot load a
Piper voice on its own. The SDK does let a plugin provide the `textToSpeech` operation for its
own model type, and this plugin does that for the Piper model format. On SDK 0.25 it registers
as a provider of the `text-to-speech` capability.

## Two backends, one model type

List exactly one worker entry in `qvac.config.json`. Application code is the same for both.

| | `qvac-tts-piper/plugin` | `qvac-tts-piper/native/plugin` |
|---|---|---|
| Runs on | `@qvac/onnx`, QVAC's ONNX Runtime addon (ONNX Runtime 1.24.2) | `qvac-tts-piper-native` and the ONNX Runtime library the app ships |
| Native code to build | none | one small addon per platform |
| While an utterance is synthesized | the worker thread is busy; other requests wait | the worker stays responsive |
| Interrupting an utterance | no | yes, through the `cancelSpeech` handler |
| Android x86_64 | no build of `@qvac/onnx` exists | builds from source |
| Upstream status | `@qvac/onnx` is no longer maintained by QVAC | uses ONNX Runtime directly |

The native entry needs `modelConfig.runtimeLibrary` (for example `"libonnxruntime.so"`). The
other entry accepts and ignores that field.

In this repository the package depends on `qvac-tts-piper-native` from the workspace. An
application that lists `qvac-tts-piper/plugin` instead must add `@qvac/onnx` 0.15.1 itself.
`@qvac/sdk`, `bare-fs` and `bare-crypto` come from the application's own QVAC install, the same
way the SDK's worker reaches its Bare modules here (see the repository `.npmrc`).

## Model config

| Field | Meaning |
|---|---|
| `configSrc` | The Piper voice config (`<voice>.onnx.json`). Defaults to `<modelSrc>.json`. |
| `voiceConfig` | The same config given inline. Use one or the other. |
| `expectedSha256`, `expectedConfigSha256` | Refuse files whose bytes do not match. |
| `noiseScale`, `lengthScale`, `noiseW` | Override the voice's own inference scales. |
| `runtimeLibrary` | ONNX Runtime shared library for the native entry. |
| `speakerId` | Speaker index for multi-speaker voices (`@qvac/onnx` entry only). |
| `threads`, `interOpThreads`, `graphOptimization` | Session settings. Defaults 2, 1, `all`; the native entry runs with exactly these. |
| `memoryArena`, `memoryPattern` | ONNX Runtime allocator settings (`@qvac/onnx` entry only). |
| `maxPhonemeIds` | Largest request accepted. Default 2000. The native entry cannot go above 4096; a larger value is refused at load. |
| `wavDirectory` | An absolute, application-private directory. Giving it turns on `synthesizeToFile` (below). |

## Input types

`textToSpeech` takes the usual `text` and `inputType` fields.

| `inputType` | `text` holds |
|---|---|
| `phoneme_ids` | The final model token ids as a JSON array. Nothing is added or removed. |
| `phonemes` | A phoneme string in the voice's symbol set. The plugin applies Piper's id rule: start symbol, pad, each phoneme followed by a pad, end symbol. |
| `text` | Plain text, only for voices whose config says `phoneme_type: "text"`. |

A voice that needs a phonemizer (`phoneme_type: "espeak"`, or a custom frontend such as Hiraia's)
is refused plain text. The plugin never guesses a pronunciation, and an unknown phoneme is an
error instead of being dropped. Phonemize in the application and send phonemes or ids.

## Output

16-bit mono PCM as a number array, like the SDK's other speech engines. Floats are clamped and
scaled by 0x8000 below zero and 0x7fff above, truncating toward zero. There is no loudness
normalisation, so a voice sounds as it did when it was approved.

The final response frame carries `stats.audioDuration` (ms), `stats.totalSamples` and
`stats.sampleRate`. Requests for one voice run one after another.

## Other handlers

Call these with `invokePlugin`: `cancelSpeech` (`{ modelId }`) cancels the utterance in flight.
It interrupts the backend where the backend can be interrupted, and the utterance's audio is
discarded either way. `voiceInfo` (`{ modelId }`) reports the backend, sample rate, scales,
request limit, whether file output is on, and load times.

## File output and exact cancellation (optional)

For applications that play WAV files and identify every request themselves, as the Hiraia Reader
app does. Load the voice with `wavDirectory`, then:

```ts
const result = await invokePlugin({ modelId, handler: 'synthesizeToFile',
  params: { modelId, requestId: 'card-12-chunk-3', ids, pauseMs: 240 } });
// { cancelled: false, requestId, wavPath, samples, sampleRate, seconds, rms, elapsedMs }
// or { cancelled: true, requestId } with no file left behind

await invokePlugin({ modelId, handler: 'cancelRequest', params: { modelId, requestId: 'card-12-chunk-3' } });
// { cancelled: true, requestId, nativeRunInterrupted }
```

- Same inference and the same 16-bit conversion as `textToSpeech`. The file is mono RIFF PCM16,
  little-endian, written completely before the call returns, followed by exactly
  `round(sampleRate * pauseMs / 1000)` silent samples (`pauseMs` 0 to 5000).
- `samples` and `seconds` do not count the trailing silence. `rms` is measured on the float
  waveform from every 64th sample.
- `ids` are final model token ids. They are checked against the voice's own symbol count and
  `maxPhonemeIds`; nothing is added or removed.
- `requestId` is the caller's: 1 to 128 letters, digits, `-` or `_`, starting with a letter or a
  digit. It becomes the file name, `<wavDirectory>/<requestId>.wav`.
- It does not queue. A second request while the voice is busy is refused (`Speech model is
  busy`), so the application decides what waits.
- `cancelRequest` cancels exactly one id. Sent before its request, the request returns
  `cancelled: true` without running. Sent while it runs, the backend is interrupted where it can
  be, and audio that still arrives is discarded. Sent after the request finished, it changes
  nothing and cannot stop the request running now. A cancel that lands while the file is being
  written removes the file. The last 256 cancelled ids are remembered.
- `unloadModel` cancels the running request, waits for the backend to finish with the session,
  and only then frees it. Requests still queued are refused instead of being run.
- The application owns playback and deleting files it has played.

### Progressive WAV output on Android

The optional native `tiledDecoder: true` load setting requires native progressive WAV format version 2.
It uses the complete phoneme input and the supplied scales for the acoustic sequence. The two
model-specific execution plans must be beside the pinned original `model.onnx`. The application
verifies the source model and both plans before opening the session. Hiraia Science generates its
plans from the original protobuf, with the initializers referencing byte ranges in that same file.

The native runner supports the original `piper-v2-encoder.plan` and `piper-v2-decoder.plan` pair.
When a verified `piper-v3-encoder.plan` and its matching decoder are present, the runner keeps the
full flow context and trims redundant vocoder work. Both formats return the same WAV interface.

During `synthesizeToFile`, the native runner writes a RIFF header and consecutive real PCM samples
to `<requestId>.wav.part`. The declared data length includes the requested trailing silence. A
progressive reader must wait for each range to be written and handle exact-request cancellation.
When decoding is slower than playback, the runner buffers the actual PCM privately until it can
supply the rest of the clip in time. A short or slow clip can reach the completed name before a
reader observes the partial name. The worker renames the complete file atomically to `<requestId>.wav`. Applications consuming
only the completed file or using the default native backend retain the 0.2.0 JavaScript contract.

## Using the source in another application

The files under `src/` and `test/`, and `qvac-tts-piper-native`'s `native/`, `CMakeLists.txt` and
`binding.cjs`, are meant to be copied unchanged, with the commit and a SHA-256 per file recorded.
Two things belong to each application:

- **The package manifests.** This repository uses pnpm (`workspace:*`). An npm project pins the
  same two packages with `file:` paths and its own `zod` version, for example
  `"qvac-tts-piper-native": "file:../qvac-tts-piper-native"`. No source file depends on which.
- **The native binary.** Build `qvac-tts-piper-native` against the application's own Bare headers
  and ONNX Runtime version (see that package's README). Prebuilt files are never shared.

## Limits

- No eSpeak. Stock Piper voices need eSpeak NG phonemes from the application.
- The audio travels as a JSON number array, as the SDK's speech contract defines it.
- With the `@qvac/onnx` entry, one utterance is one synchronous ONNX Runtime call on the
  worker's thread. Keep utterances short, or use the native entry.

## Tests

`npm test` covers the config parser, the id rule, input handling, the PCM conversion, the WAV
writer, and the plugin definition with a stand-in backend: request ordering, exact cancellation,
unload, request limits and file output.
