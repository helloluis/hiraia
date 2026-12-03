// Backend on the qvac-tts-piper-native addon: the ONNX Runtime C API on libuv worker threads.
// The worker's JS thread stays free while an utterance is synthesized, and a run can be
// interrupted. The application supplies the ONNX Runtime shared library it already ships.
import native from 'qvac-tts-piper-native'

const FIXED = { threads: 2, interOpThreads: 1, graphOptimization: 'all' }

export const nativeBackend = {
  name: 'native',
  addonPackage: 'qvac-tts-piper-native',
  /** The addon refuses longer requests (native/binding.cc), so the plugin refuses them first. */
  maxPhonemeIds: 4096,

  configShape: (z) => ({
    /** Path or library name of the ONNX Runtime shared library to load, e.g. "libonnxruntime.so". */
    runtimeLibrary: z.string().min(1),
    tiledDecoder: z.boolean().optional()
  }),

  async open (modelPath, options) {
    // The addon builds its session with these settings; refuse a config that asks for others.
    for (const [key, value] of Object.entries(FIXED)) {
      if (options[key] !== undefined && options[key] !== value) {
        throw new Error(`The native backend runs with ${key}=${value}; remove the override`)
      }
    }
    if (options.memoryArena === false || options.memoryPattern === false) {
      throw new Error('The native backend does not expose ONNX Runtime allocator settings')
    }
    if (options.tiledDecoder) {
      if (native.progressiveWavVersion !== 1) throw new Error('This native runner does not support progressive Piper WAV v1')
      return native.load(modelPath, options.runtimeLibrary, true)
    }
    return native.load(modelPath, options.runtimeLibrary)
  },

  // The addon does not expose graph metadata; a wrong graph fails in ONNX Runtime on first run.
  inputs () {
    return null
  },

  run (session, ids, scales, context) {
    return native.synthesize(session, context.requestId, ids, scales[0], scales[1], scales[2])
  },

  renderFile (session, ids, scales, requestId, path, pauseMs) {
    return native.synthesize(session, requestId, ids, scales[0], scales[1], scales[2], path, pauseMs)
  },

  cancel (session, requestId) {
    return native.cancel(session, requestId)
  },

  close (session) {
    native.unload(session)
  },

  describe () {
    return { providers: ['CPUExecutionProvider'] }
  }
}
