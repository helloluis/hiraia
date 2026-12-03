// Shared plugin definition for Piper-family VITS voices. It has no Bare, Node or addon imports:
// the entry modules (plugin.js, plugin-native.js) pass in the file system, hashing, the SDK's
// plugin helpers and a backend, so this file is the same under the QVAC worker and under tests.
//
// A backend runs one ONNX session:
//   name, addonPackage
//   configShape(z)                        extra loadModel config fields, or {}
//   open(modelPath, options)              -> session (may be a promise)
//   inputs(session)                       -> [{ name, type }] or null when it cannot inspect the graph
//   run(session, ids, scales, context)    -> Float32Array waveform (may be a promise)
//   cancel(session, requestId)            -> boolean, optional
//   close(session)
//   describe()                            -> plain object for voiceInfo

import {
  PIPER_MODEL_TYPE,
  DEFAULT_MAX_PHONEME_IDS,
  parseVoiceConfig,
  requestToIds,
  floatToInt16,
  scalesFor
} from './piper-core.js'

const DEFAULT_FRAME_SAMPLES = 8192
const HASH_CHUNK_BYTES = 1024 * 1024

function pluginError (code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

export function createPiperPlugin ({ backend, fs, crypto, z, definePlugin, defineHandler }) {
  const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/, 'must be a lower-case SHA-256 hex digest')
  // Same shapes the SDK accepts for `modelSrc`: a path/URL string or a model descriptor.
  const sourceSchema = z.union([z.string().min(1), z.object({ src: z.string().min(1) }).catchall(z.unknown())])

  const loadConfigSchema = z
    .object({
      /** Piper voice config (`<voice>.onnx.json`). Defaults to `<modelSrc>.json` beside the model. */
      configSrc: sourceSchema.optional(),
      /** The same voice config given inline, for applications that already hold it. Excludes configSrc. */
      voiceConfig: z.record(z.string(), z.unknown()).optional(),
      /** Refuse to open a model file whose bytes do not match. */
      expectedSha256: sha256Schema.optional(),
      /** Refuse a voice config whose bytes do not match. */
      expectedConfigSha256: sha256Schema.optional(),
      /** Overrides for the voice config's inference scales. Omit to keep the voice's own values. */
      noiseScale: z.number().min(0).max(4).optional(),
      lengthScale: z.number().positive().max(8).optional(),
      noiseW: z.number().min(0).max(4).optional(),
      /** Speaker index for multi-speaker voices. */
      speakerId: z.number().int().nonnegative().optional(),
      /** ONNX Runtime intra-op threads. Default 2. */
      threads: z.number().int().positive().max(64).optional(),
      /** ONNX Runtime inter-op threads. Default 1. */
      interOpThreads: z.number().int().positive().max(64).optional(),
      graphOptimization: z.enum(['disable', 'basic', 'extended', 'all']).optional(),
      /** ONNX Runtime CPU memory arena. Default true (ONNX Runtime's own default). */
      memoryArena: z.boolean().optional(),
      /** ONNX Runtime memory-pattern planning. Default true (ONNX Runtime's own default). */
      memoryPattern: z.boolean().optional(),
      maxPhonemeIds: z.number().int().positive().max(20000).optional(),
      /** PCM samples per response frame. */
      frameSamples: z.number().int().min(256).max(1 << 20).optional(),
      ...backend.configShape(z)
    })
    .strict()
    .refine((config) => !(config.configSrc !== undefined && config.voiceConfig !== undefined), {
      message: 'Give either configSrc or voiceConfig, not both'
    })

  // Wire-compatible with the SDK's own textToSpeech request and response. The SDK validates the
  // typed request before dispatch; these schemas also cover calls made through invokePluginStream.
  const ttsRequestSchema = z
    .object({
      type: z.literal('textToSpeech').optional(),
      modelId: z.string(),
      inputType: z.string().default('text'),
      text: z.string().min(1),
      stream: z.boolean().default(true)
    })
    .catchall(z.unknown())

  const ttsResponseSchema = z.object({
    type: z.literal('textToSpeech'),
    buffer: z.array(z.number()),
    done: z.boolean().default(false),
    stats: z
      .object({
        audioDuration: z.number().optional(),
        totalSamples: z.number().optional(),
        // Additions a newer SDK keeps and an older one ignores.
        sampleRate: z.number().optional(),
        inferenceMs: z.number().optional(),
        phonemeIds: z.number().optional()
      })
      .optional()
  })

  function sha256File (path) {
    const hash = crypto.createHash('sha256')
    const fd = fs.openSync(path, 'r')
    try {
      const chunk = Buffer.alloc(HASH_CHUNK_BYTES)
      // Explicit offsets: Bare's fs treats -1, not null, as "current position".
      let position = 0
      for (;;) {
        const read = fs.readSync(fd, chunk, 0, chunk.length, position)
        if (read <= 0) break
        hash.update(read === chunk.length ? chunk : chunk.subarray(0, read))
        position += read
      }
    } finally {
      fs.closeSync(fd)
    }
    return hash.digest('hex')
  }

  const models = new Map()
  let requestCounter = 0

  class PiperVoiceModel {
    constructor ({ modelId, modelPath, configPath, options }) {
      this.modelId = modelId
      this.modelPath = modelPath
      this.configPath = configPath
      this.options = options
      this.session = null
      this.voice = null
      this.scales = null
      this.hasSpeakerInput = false
      this.loadInfo = null
      this.activeRequest = null
      this.cancelled = null
      this.line = Promise.resolve()
    }

    async load () {
      if (this.session !== null) return
      const { options } = this
      const started = Date.now()

      let verifyMs = 0
      if (options.expectedSha256) {
        const t = Date.now()
        const actual = sha256File(this.modelPath)
        verifyMs = Date.now() - t
        if (actual !== options.expectedSha256) {
          throw pluginError('PIPER_MODEL_INTEGRITY', `Voice model SHA-256 mismatch: expected ${options.expectedSha256}, found ${actual}`)
        }
      }

      let rawVoiceConfig = options.voiceConfig
      if (rawVoiceConfig === undefined) {
        const configBytes = fs.readFileSync(this.configPath)
        if (options.expectedConfigSha256) {
          const actual = crypto.createHash('sha256').update(configBytes).digest('hex')
          if (actual !== options.expectedConfigSha256) {
            throw pluginError('PIPER_CONFIG_INTEGRITY', `Voice config SHA-256 mismatch: expected ${options.expectedConfigSha256}, found ${actual}`)
          }
        }
        rawVoiceConfig = JSON.parse(configBytes.toString('utf8'))
      } else if (options.expectedConfigSha256) {
        throw pluginError('PIPER_CONFIG_INTEGRITY', 'expectedConfigSha256 applies to configSrc, not to an inline voiceConfig')
      }
      const voice = parseVoiceConfig(rawVoiceConfig)

      const sessionStarted = Date.now()
      const session = await backend.open(this.modelPath, options)
      try {
        const described = backend.inputs(session)
        if (described) {
          const inputs = new Map(described.map((input) => [input.name, input]))
          const expect = (name, type) => {
            const input = inputs.get(name)
            if (!input || input.type !== type) {
              throw pluginError('PIPER_MODEL_CONTRACT', `Not a Piper VITS graph: input "${name}" (${type}) is missing`)
            }
          }
          expect('input', 'int64')
          expect('input_lengths', 'int64')
          expect('scales', 'float32')
          this.hasSpeakerInput = inputs.has('sid')
        }
        if (this.hasSpeakerInput && (options.speakerId ?? 0) >= voice.numSpeakers) {
          throw pluginError('PIPER_MODEL_CONTRACT', `speakerId ${options.speakerId} is outside this voice's ${voice.numSpeakers} speakers`)
        }
        if (!this.hasSpeakerInput && options.speakerId) {
          throw pluginError('PIPER_MODEL_CONTRACT', 'speakerId was given for a voice or backend without speaker selection')
        }
      } catch (error) {
        await backend.close(session)
        throw error
      }

      this.session = session
      this.voice = voice
      this.scales = scalesFor(voice, options)
      this.maxIds = options.maxPhonemeIds ?? DEFAULT_MAX_PHONEME_IDS
      this.frameSamples = options.frameSamples ?? DEFAULT_FRAME_SAMPLES
      this.loadInfo = { verifyMs, sessionMs: Date.now() - sessionStarted, totalMs: Date.now() - started }
      models.set(this.modelId, this)
    }

    /** One utterance in, 16-bit PCM out. Requests for one voice run one after another. */
    synthesize (ids) {
      const work = this.line.then(async () => {
        if (this.session === null) throw pluginError('PIPER_NOT_LOADED', 'Voice model is not loaded')
        const requestId = `tts-${++requestCounter}`
        this.activeRequest = requestId
        const started = Date.now()
        try {
          const waveform = await backend.run(this.session, ids, this.scales, {
            requestId,
            speakerId: this.hasSpeakerInput ? (this.options.speakerId ?? 0) : undefined
          })
          if (!waveform || waveform.length === 0) {
            throw pluginError(this.cancelled === requestId ? 'PIPER_CANCELLED' : 'PIPER_INVALID_OUTPUT', this.cancelled === requestId ? 'Speech request was cancelled' : 'Voice model produced no audio')
          }
          return { pcm: floatToInt16(waveform), inferenceMs: Date.now() - started }
        } finally {
          this.activeRequest = null
        }
      })
      this.line = work.catch(() => {})
      return work
    }

    /** Interrupt the utterance in flight, where the backend can. */
    cancel () {
      if (this.session === null || this.activeRequest === null || !backend.cancel) return false
      this.cancelled = this.activeRequest
      return Boolean(backend.cancel(this.session, this.activeRequest))
    }

    async unload () {
      models.delete(this.modelId)
      if (this.session === null) return
      const session = this.session
      this.cancel()
      await this.line
      this.session = null
      await backend.close(session)
    }
  }

  const find = (modelId) => {
    const model = models.get(modelId)
    if (!model) throw pluginError('PIPER_NOT_LOADED', `No Piper voice is loaded as ${modelId}`)
    return model
  }

  return definePlugin({
    modelType: PIPER_MODEL_TYPE,
    displayName: `TTS (Piper VITS, ${backend.name})`,
    addonPackage: backend.addonPackage,
    loadConfigSchema,

    // SDK 0.25 capability contract. Older SDKs ignore the field.
    provides: [{ id: 'text-to-speech', version: 1 }],

    async resolveConfig (config, ctx) {
      const { configSrc, ...runtime } = config
      if (configSrc === undefined) return { config: runtime }
      return { config: runtime, artifacts: { configPath: await ctx.resolveModelPath(configSrc) } }
    },

    createModel (params) {
      const model = new PiperVoiceModel({
        modelId: params.modelId,
        modelPath: params.modelPath,
        configPath: params.artifacts?.configPath ?? `${params.modelPath}.json`,
        options: params.modelConfig ?? {}
      })
      return { model }
    },

    handlers: {
      textToSpeech: defineHandler({
        requestSchema: ttsRequestSchema,
        responseSchema: ttsResponseSchema,
        streaming: true,
        // SDK 0.17 has no cancel hook for plugin handlers; `cancelSpeech` below is the explicit one.
        cancel: { scope: 'none' },
        handler: async function * (request) {
          const model = find(request.modelId)
          const ids = requestToIds({ inputType: request.inputType ?? 'text', text: request.text }, model.voice, model.maxIds)
          const { pcm, inferenceMs } = await model.synthesize(ids)
          const frame = request.stream === false ? pcm.length : model.frameSamples
          for (let offset = 0; offset < pcm.length; offset += frame) {
            yield { type: 'textToSpeech', buffer: Array.from(pcm.subarray(offset, offset + frame)), done: false }
          }
          yield {
            type: 'textToSpeech',
            buffer: [],
            done: true,
            stats: {
              audioDuration: Math.round((pcm.length * 1000) / model.voice.sampleRate),
              totalSamples: pcm.length,
              sampleRate: model.voice.sampleRate,
              inferenceMs,
              phonemeIds: ids.length
            }
          }
        }
      }),

      // Not part of the speech contract: stop the utterance being synthesized for this voice.
      cancelSpeech: defineHandler({
        requestSchema: z.object({ modelId: z.string() }).catchall(z.unknown()),
        responseSchema: z.object({ interrupted: z.boolean() }),
        streaming: false,
        handler: async (request) => ({ interrupted: find(request.modelId).cancel() })
      }),

      // Not part of the speech contract: lets an application read what was actually loaded.
      voiceInfo: defineHandler({
        requestSchema: z.object({ modelId: z.string() }).catchall(z.unknown()),
        responseSchema: z.object({
          backend: z.string(),
          sampleRate: z.number(),
          scales: z.array(z.number()),
          numSymbols: z.number(),
          numSpeakers: z.number(),
          phonemeType: z.string(),
          maxPhonemeIds: z.number(),
          providers: z.array(z.string()),
          canInterrupt: z.boolean(),
          load: z.object({ verifyMs: z.number(), sessionMs: z.number(), totalMs: z.number() })
        }),
        streaming: false,
        handler: async (request) => {
          const model = find(request.modelId)
          return {
            backend: backend.name,
            sampleRate: model.voice.sampleRate,
            scales: Array.from(model.scales),
            numSymbols: model.voice.numSymbols,
            numSpeakers: model.voice.numSpeakers,
            phonemeType: model.voice.phonemeType,
            maxPhonemeIds: model.maxIds,
            providers: backend.describe().providers ?? [],
            canInterrupt: typeof backend.cancel === 'function',
            load: model.loadInfo
          }
        }
      })
    }
  })
}
