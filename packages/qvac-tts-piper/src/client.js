// Client-side entry (Metro-safe, no Bare or Node imports).
//
// Applications use the SDK's own speech API with this plugin:
//
//   const modelId = await loadModel({ modelSrc, modelType: PIPER_MODEL_TYPE, modelConfig })
//   const { buffer } = textToSpeech({ modelId, text, inputType: INPUT_TYPES.phonemes, stream: false })
//
// The helpers below only spare callers from formatting the request text by hand.

export { PIPER_MODEL_TYPE, INPUT_TYPES, phonemesToIds, floatToInt16 } from './piper-core.js'

/** The worker-side plugin specifier to list in `qvac.config.json`. */
export const PIPER_PLUGIN = 'qvac-tts-piper/plugin'

/** The same plugin on the native runner (qvac-tts-piper-native). Use one entry or the other. */
export const PIPER_NATIVE_PLUGIN = 'qvac-tts-piper/native/plugin'

/** `text` value for `inputType: "phoneme_ids"`. */
export function phonemeIdsText (ids) {
  if (!Array.isArray(ids) || ids.length === 0 || !ids.every((n) => Number.isInteger(n) && n >= 0)) {
    throw new TypeError('phoneme ids must be a non-empty array of non-negative integers')
  }
  return JSON.stringify(ids)
}

/** The SDK returns 16-bit PCM as a plain number array; this gives it back as Int16Array. */
export function toInt16 (buffer) {
  return Int16Array.from(buffer)
}

/** 16-bit mono WAV bytes, with optional trailing silence, for a PCM clip. */
export function pcm16Wav (pcm, sampleRate, trailingSilenceMs = 0) {
  const silence = Math.round((sampleRate * Math.max(0, trailingSilenceMs)) / 1000)
  const count = pcm.length + silence
  const bytes = new Uint8Array(44 + count * 2)
  const view = new DataView(bytes.buffer)
  const ascii = (offset, s) => { for (let i = 0; i < s.length; i += 1) view.setUint8(offset + i, s.charCodeAt(i)) }
  ascii(0, 'RIFF')
  view.setUint32(4, 36 + count * 2, true)
  ascii(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  ascii(36, 'data')
  view.setUint32(40, count * 2, true)
  for (let i = 0; i < pcm.length; i += 1) view.setInt16(44 + i * 2, pcm[i], true)
  return bytes
}
