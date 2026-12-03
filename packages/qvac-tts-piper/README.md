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
| `maxPhonemeIds` | Largest request accepted. Default 2000. |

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

Call these with `invokePlugin`: `cancelSpeech` (`{ modelId }`) interrupts the utterance in
flight where the backend can, and `voiceInfo` (`{ modelId }`) reports the backend, sample rate,
scales and load times.

## Limits

- No eSpeak. Stock Piper voices need eSpeak NG phonemes from the application.
- The audio travels as a JSON number array, as the SDK's speech contract defines it.
- With the `@qvac/onnx` entry, one utterance is one synchronous ONNX Runtime call on the
  worker's thread. Keep utterances short, or use the native entry.

## Tests

`npm test` covers the config parser, the id rule, input handling, the PCM conversion and the
plugin definition with a stand-in backend.
