// Backend on `@qvac/onnx`, QVAC's ONNX Runtime addon for Bare. No native code of our own.
// Its JS API runs a session synchronously, so one utterance occupies the worker thread.
import onnx from '@qvac/onnx'

export const qvacOnnxBackend = {
  name: 'qvac-onnx',
  addonPackage: '@qvac/onnx',
  // Accepted and ignored, so an application can use one loadModel config with either backend.
  configShape: (z) => ({ runtimeLibrary: z.string().min(1).optional() }),

  open (modelPath, options) {
    return onnx.createSession(modelPath, {
      provider: 'cpu',
      optimization: options.graphOptimization ?? 'all',
      intraOpThreads: options.threads ?? 2,
      interOpThreads: options.interOpThreads ?? 1,
      enableCpuMemArena: options.memoryArena ?? true,
      enableMemoryPattern: options.memoryPattern ?? true
    })
  },

  inputs (session) {
    return onnx.getInputInfo(session)
  },

  run (session, ids, scales, context) {
    const feeds = [
      { name: 'input', shape: [1, ids.length], type: 'int64', data: BigInt64Array.from(ids, BigInt) },
      { name: 'input_lengths', shape: [1], type: 'int64', data: BigInt64Array.from([BigInt(ids.length)]) },
      { name: 'scales', shape: [3], type: 'float32', data: scales }
    ]
    if (context.speakerId !== undefined) {
      feeds.push({ name: 'sid', shape: [1], type: 'int64', data: BigInt64Array.from([BigInt(context.speakerId)]) })
    }
    return onnx.run(session, feeds)[0].data
  },

  close (session) {
    onnx.destroySession(session)
  },

  describe () {
    return { providers: onnx.getAvailableProviders() }
  }
}
