// node --test packages/qvac-tts-piper/test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  parseVoiceConfig, phonemesToIds, parsePhonemeIds, requestToIds, floatToInt16, scalesFor, INPUT_TYPES
} from '../src/piper-core.js'

const config = (extra = {}) => ({
  audio: { sample_rate: 22050 },
  phoneme_type: 'espeak',
  num_symbols: 256,
  num_speakers: 1,
  inference: { noise_scale: 0.667, length_scale: 1, noise_w: 0.8 },
  phoneme_id_map: { _: [0], '^': [1], $: [2], ' ': [3], a: [14], ŋ: [44], ˈ: [120], '.': [10], '̃': [141], n: [26] },
  ...extra
})

test('voice config: reads rate, scales and symbol count; ignores vendor keys', () => {
  const v = parseVoiceConfig(config({ hiraia: { requires_external_phoneme_frontend: true } }))
  assert.equal(v.sampleRate, 22050)
  assert.equal(v.numSymbols, 256)
  assert.deepEqual([v.noiseScale, v.lengthScale, v.noiseW], [0.667, 1, 0.8])
  assert.equal(v.phonemeType, 'espeak')
})

test('voice config: Piper defaults apply when inference is absent', () => {
  const raw = config(); delete raw.inference
  const v = parseVoiceConfig(raw)
  assert.deepEqual([v.noiseScale, v.lengthScale, v.noiseW], [0.667, 1, 0.8])
})

test('voice config: rejects a missing map, missing specials and out-of-range ids', () => {
  assert.throws(() => parseVoiceConfig({ audio: { sample_rate: 22050 } }), /phoneme_id_map/)
  const noEos = config(); delete noEos.phoneme_id_map.$
  assert.throws(() => parseVoiceConfig(noEos), /lacks/)
  assert.throws(() => parseVoiceConfig(config({ num_symbols: 100 })), /beyond num_symbols/)
  assert.throws(() => parseVoiceConfig(config({ audio: { sample_rate: 0 } })), /sample_rate/)
  assert.throws(() => parseVoiceConfig(config({ inference: { length_scale: 0 } })), /length_scale/)
})

test('phonemes to ids: BOS, pad, phoneme+pad..., EOS', () => {
  const v = parseVoiceConfig(config())
  assert.deepEqual(phonemesToIds('aŋ', v.phonemeIdMap), [1, 0, 14, 0, 44, 0, 2])
})

test('phonemes to ids: input is decomposed, so a precomposed letter maps through its parts', () => {
  const v = parseVoiceConfig(config())
  // "ñ" (U+00F1) -> "n" + U+0303
  assert.deepEqual(phonemesToIds('ñ', v.phonemeIdMap), [1, 0, 26, 0, 141, 0, 2])
})

test('phonemes to ids: unknown and reserved symbols are errors, never dropped', () => {
  const v = parseVoiceConfig(config())
  assert.throws(() => phonemesToIds('aqa', v.phonemeIdMap), /Unsupported or reserved phoneme "q"/)
  for (const reserved of ['^', '$', '_']) assert.throws(() => phonemesToIds(`a${reserved}a`, v.phonemeIdMap), /reserved/)
  assert.throws(() => phonemesToIds('', v.phonemeIdMap), /empty/)
})

test('phoneme ids: JSON array of in-range non-negative integers only', () => {
  assert.deepEqual(parsePhonemeIds('[1,0,14,0,2]', 256), [1, 0, 14, 0, 2])
  for (const bad of ['', 'abc', '[]', '[1.5]', '[-1]', '{"a":1}', '[1,"2"]', '[256]']) {
    assert.throws(() => parsePhonemeIds(bad, 256), /phoneme|Phoneme/)
  }
})

test('request routing: ids, phonemes, and refusal of plain text for phonemized voices', () => {
  const v = parseVoiceConfig(config())
  assert.deepEqual(requestToIds({ inputType: INPUT_TYPES.phonemeIds, text: '[1,0,2]' }, v), [1, 0, 2])
  assert.deepEqual(requestToIds({ inputType: INPUT_TYPES.phonemes, text: 'a' }, v), [1, 0, 14, 0, 2])
  assert.throws(() => requestToIds({ inputType: 'text', text: 'a' }, v), /needs a phonemizer/)
  assert.throws(() => requestToIds({ inputType: 'ssml', text: 'a' }, v), /Unsupported inputType/)
})

test('request routing: text voices map lower-cased code points', () => {
  const v = parseVoiceConfig(config({ phoneme_type: 'text' }))
  assert.deepEqual(requestToIds({ inputType: 'text', text: 'A a' }, v), [1, 0, 14, 0, 3, 0, 14, 0, 2])
})

test('request routing: over-long requests are refused with the limit', () => {
  const v = parseVoiceConfig(config())
  assert.throws(() => requestToIds({ inputType: 'phoneme_ids', text: JSON.stringify(Array(11).fill(14)) }, v, 10), /limit is 10/)
})

test('PCM conversion matches the shipped WAV writer rule exactly', () => {
  const samples = new Float32Array([0, 0.5, -0.5, 1, -1, 1.7, -1.7, 0.00002, -0.00002, 0.999999, -0.999999])
  // Reference: DataView.setInt16(clamp(s) < 0 ? s * 0x8000 : s * 0x7fff), as in wav.ts.
  const view = new DataView(new ArrayBuffer(samples.length * 2))
  samples.forEach((x, i) => { const s = Math.max(-1, Math.min(1, x)); view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true) })
  const expected = Array.from({ length: samples.length }, (_, i) => view.getInt16(i * 2, true))
  assert.deepEqual(Array.from(floatToInt16(samples)), expected)
  assert.deepEqual(Array.from(floatToInt16(new Float32Array([1, -1]))), [32767, -32768])
})

test('PCM conversion: random waveform agrees with the DataView rule on every sample', () => {
  const n = 50000; const samples = new Float32Array(n)
  let seed = 12345
  for (let i = 0; i < n; i += 1) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; samples[i] = (seed / 0x7fffffff) * 2.4 - 1.2 }
  const view = new DataView(new ArrayBuffer(n * 2))
  for (let i = 0; i < n; i += 1) { const s = Math.max(-1, Math.min(1, samples[i])); view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true) }
  const got = floatToInt16(samples)
  for (let i = 0; i < n; i += 1) assert.equal(got[i], view.getInt16(i * 2, true))
})

test('PCM conversion refuses NaN and infinities', () => {
  assert.throws(() => floatToInt16(new Float32Array([0, NaN])), /non-finite/)
  assert.throws(() => floatToInt16(new Float32Array([Infinity])), /non-finite/)
})

test('scales: voice values by default, explicit overrides win, zero is allowed for noise', () => {
  const v = parseVoiceConfig(config())
  assert.deepEqual(Array.from(scalesFor(v)), Array.from(new Float32Array([0.667, 1, 0.8])))
  assert.deepEqual(Array.from(scalesFor(v, { noiseScale: 0, noiseW: 0 })), [0, 1, 0])
  assert.deepEqual(Array.from(scalesFor(v, { lengthScale: 1.12 })), Array.from(new Float32Array([0.667, 1.12, 0.8])))
})
