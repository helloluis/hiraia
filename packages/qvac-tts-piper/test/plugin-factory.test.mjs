// node --test test/plugin-factory.test.mjs
// Exercises the shared plugin definition with a stand-in backend, outside the QVAC worker.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { z } from 'zod'
import { createPiperPlugin } from '../src/plugin-factory.js'

const voiceConfig = {
  audio: { sample_rate: 22050 },
  phoneme_type: 'espeak',
  num_symbols: 256,
  inference: { noise_scale: 0.667, length_scale: 1, noise_w: 0.8 },
  phoneme_id_map: { _: [0], '^': [1], $: [2], a: [14], ŋ: [44] }
}

function fakeBackend (overrides = {}) {
  const log = []
  let nextSession = 1
  const backend = {
    name: 'fake',
    addonPackage: 'none',
    configShape: () => ({}),
    open: async (modelPath, options) => { log.push(['open', modelPath, options]); return nextSession++ },
    inputs: () => [{ name: 'input', type: 'int64' }, { name: 'input_lengths', type: 'int64' }, { name: 'scales', type: 'float32' }],
    run: async (session, ids, scales, context) => { log.push(['run', session, [...ids], Array.from(scales), context]); return new Float32Array([0, 0.5, -0.5, 2, -2]) },
    close: (session) => { log.push(['close', session]) },
    describe: () => ({ providers: ['FakeProvider'] }),
    ...overrides
  }
  return { backend, log }
}

function build (backend) {
  return createPiperPlugin({ backend, fs, crypto, z, definePlugin: (p) => p, defineHandler: (h) => h })
}

async function load (plugin, modelConfig, modelId = 'm1', modelPath = '/nonexistent/voice.onnx') {
  const parsed = plugin.loadConfigSchema.parse(modelConfig)
  const resolved = await plugin.resolveConfig(parsed, { resolveModelPath: async (src) => src })
  const { model } = plugin.createModel({ modelId, modelPath, modelConfig: resolved.config, artifacts: resolved.artifacts })
  await model.load(false)
  return model
}

async function speak (plugin, request) {
  const frames = []
  for await (const frame of plugin.handlers.textToSpeech.handler({ modelId: 'm1', inputType: 'phoneme_ids', stream: false, ...request })) frames.push(frame)
  return frames
}

test('registers the standard speech operation for the tts-piper model type', () => {
  const plugin = build(fakeBackend().backend)
  assert.equal(plugin.modelType, 'tts-piper')
  assert.equal(plugin.handlers.textToSpeech.streaming, true)
  assert.deepEqual(plugin.provides, [{ id: 'text-to-speech', version: 1 }])
  assert.equal(plugin.addonPackage, 'none')
})

test('config: strict, and configSrc excludes voiceConfig', () => {
  const plugin = build(fakeBackend().backend)
  assert.equal(plugin.loadConfigSchema.safeParse({ voiceConfig }).success, true)
  assert.equal(plugin.loadConfigSchema.safeParse({ voiceConfig, configSrc: '/x.json' }).success, false)
  assert.equal(plugin.loadConfigSchema.safeParse({ voiceConfig, unknownField: 1 }).success, false)
  assert.equal(plugin.loadConfigSchema.safeParse({ voiceConfig, expectedSha256: 'XYZ' }).success, false)
})

test('one request: ids pass through, scales come from the voice, PCM uses the shipped rule', async () => {
  const { backend, log } = fakeBackend()
  const plugin = build(backend)
  await load(plugin, { voiceConfig })
  const frames = await speak(plugin, { text: '[1,0,14,0,2]' })
  const run = log.find((e) => e[0] === 'run')
  assert.deepEqual(run[2], [1, 0, 14, 0, 2])
  assert.deepEqual(run[3], Array.from(new Float32Array([0.667, 1, 0.8])))
  assert.deepEqual(frames[0].buffer, [0, 16383, -16384, 32767, -32768])
  const last = frames.at(-1)
  assert.equal(last.done, true)
  assert.deepEqual(last.buffer, [])
  assert.equal(last.stats.totalSamples, 5)
  assert.equal(last.stats.sampleRate, 22050)
  assert.equal(last.stats.phonemeIds, 5)
})

test('phonemes are mapped with the Piper rule; plain text is refused for a phonemized voice', async () => {
  const { backend, log } = fakeBackend()
  const plugin = build(backend)
  await load(plugin, { voiceConfig })
  await speak(plugin, { text: 'aŋ', inputType: 'phonemes' })
  assert.deepEqual(log.find((e) => e[0] === 'run')[2], [1, 0, 14, 0, 44, 0, 2])
  await assert.rejects(() => speak(plugin, { text: 'hello', inputType: 'text' }), /needs a phonemizer/)
})

test('scale overrides and streaming frames', async () => {
  const { backend, log } = fakeBackend({ run: async (s, ids, scales) => { log.push(['run', s, ids, Array.from(scales)]); return new Float32Array(1000) } })
  const plugin = build(backend)
  await load(plugin, { voiceConfig, noiseScale: 0, noiseW: 0, frameSamples: 256 })
  const frames = await speak(plugin, { text: '[1,0,2]', stream: true })
  assert.deepEqual(log.find((e) => e[0] === 'run')[3], [0, 1, 0])
  assert.deepEqual(frames.map((f) => f.buffer.length), [256, 256, 256, 232, 0])
})

test('integrity: a model whose bytes differ is never opened; a matching one is', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'piper-plugin-'))
  const modelPath = path.join(dir, 'voice.onnx')
  fs.writeFileSync(modelPath, Buffer.alloc(3 * 1024 * 1024 + 17, 7))
  fs.writeFileSync(modelPath + '.json', JSON.stringify(voiceConfig))
  const good = crypto.createHash('sha256').update(fs.readFileSync(modelPath)).digest('hex')
  const { backend, log } = fakeBackend()
  const plugin = build(backend)
  await assert.rejects(() => load(plugin, { expectedSha256: '0'.repeat(64) }, 'm1', modelPath), /SHA-256 mismatch/)
  assert.equal(log.filter((e) => e[0] === 'open').length, 0)
  const model = await load(plugin, { expectedSha256: good }, 'm1', modelPath)
  assert.equal(log.filter((e) => e[0] === 'open').length, 1)
  assert.equal(model.voice.sampleRate, 22050) // read from <model>.json
  fs.rmSync(dir, { recursive: true, force: true })
})

test('a graph without the Piper inputs is rejected and its session closed', async () => {
  const { backend, log } = fakeBackend({ inputs: () => [{ name: 'input_ids', type: 'int64' }] })
  const plugin = build(backend)
  await assert.rejects(() => load(plugin, { voiceConfig }), /Not a Piper VITS graph/)
  assert.deepEqual(log.map((e) => e[0]), ['open', 'close'])
})

test('requests for one voice run one at a time, in order', async () => {
  let running = 0; let maxRunning = 0; const order = []
  const { backend } = fakeBackend({
    run: async (s, ids) => { running += 1; maxRunning = Math.max(maxRunning, running); await new Promise((r) => setTimeout(r, 10)); order.push(ids[0]); running -= 1; return new Float32Array([0.1]) }
  })
  const plugin = build(backend)
  await load(plugin, { voiceConfig })
  await Promise.all([speak(plugin, { text: '[3]' }), speak(plugin, { text: '[4]' }), speak(plugin, { text: '[5]' })])
  assert.equal(maxRunning, 1)
  assert.deepEqual(order, [3, 4, 5])
})

test('cancelSpeech interrupts where the backend can, and a cancelled run is an error, not silence', async () => {
  let release
  const cancelled = []
  const { backend } = fakeBackend({
    run: () => new Promise((resolve) => { release = () => resolve(new Float32Array(0)) }),
    cancel: (session, requestId) => { cancelled.push(requestId); release(); return true }
  })
  const plugin = build(backend)
  await load(plugin, { voiceConfig })
  const pending = speak(plugin, { text: '[1,0,2]' })
  await new Promise((r) => setTimeout(r, 5))
  assert.deepEqual(await plugin.handlers.cancelSpeech.handler({ modelId: 'm1' }), { interrupted: true })
  await assert.rejects(() => pending, /cancelled/)
  assert.equal(cancelled.length, 1)
  assert.deepEqual(await plugin.handlers.cancelSpeech.handler({ modelId: 'm1' }), { interrupted: false })
})

test('unload closes the session and later requests fail', async () => {
  const { backend, log } = fakeBackend()
  const plugin = build(backend)
  const model = await load(plugin, { voiceConfig })
  await model.unload()
  assert.deepEqual(log.at(-1), ['close', 1])
  await assert.rejects(() => speak(plugin, { text: '[1,0,2]' }), /No Piper voice is loaded/)
})
