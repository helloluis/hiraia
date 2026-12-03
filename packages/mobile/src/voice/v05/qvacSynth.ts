/**
 * Piper voices through the QVAC speech API.
 *
 * The frozen frontend still turns text into phoneme ids. This module only moves where the
 * acoustic model runs: inside QVAC's worker (the `tts-piper` plugin), reached through the SDK's
 * own loadModel / textToSpeech / unloadModel calls.
 * It imports nothing from React Native, so the tests can drive it with a stand-in SDK.
 */

/** Model type registered by the qvac-tts-piper plugin (see qvac.config.json). */
export const PIPER_MODEL_TYPE = 'tts-piper';

/** The settings both voices were accepted with. A change needs a new listening round. */
export const ACCEPTED_SCALES = { noiseScale: 0.667, lengthScale: 1, noiseW: 0.8 } as const;

/** Same ONNX Runtime session settings as the previous in-app session. */
export const SESSION_OPTIONS = { threads: 2, interOpThreads: 1, graphOptimization: 'all' } as const;

/**
 * The ONNX Runtime library the app already ships (pinned in scripts/verify-expanded-mini-apk.py).
 * The plugin's native entry loads it inside the QVAC worker; its other entry ignores the field.
 */
export const RUNTIME_LIBRARY = 'libonnxruntime.so';

export type PiperFile = { wavPath: string; samples: number; sampleRate: number; elapsedMs: number };
export type PhonemeMap = { num_symbols: number; phoneme_id_map: Record<string, number[]> };

/** The three SDK calls this module needs. `@qvac/sdk` satisfies it. */
export type QvacSpeech = {
  loadModel(options: ReturnType<typeof piperLoadOptions>): Promise<string>;
  unloadModel(options: { modelId: string; autoClose?: boolean }): Promise<void>;
  invokePlugin?(request: { modelId: string; handler: string; params: Record<string, unknown> }): Promise<unknown>;
  textToSpeech(params: { modelId: string; text: string; inputType: string; stream: boolean }): {
    buffer: Promise<number[]>;
  };
};

/** loadModel options for one Piper voice file, built from the frontend data the app already ships. */
export function piperLoadOptions(path: string, sampleRate: number, map: PhonemeMap, wavDirectory?: string, tiledDecoder = false) {
  return {
    modelSrc: path,
    modelType: PIPER_MODEL_TYPE,
    modelConfig: {
      voiceConfig: {
        audio: { sample_rate: sampleRate },
        num_symbols: map.num_symbols,
        num_speakers: 1,
        phoneme_type: 'espeak',
        phoneme_id_map: map.phoneme_id_map,
      },
      ...(tiledDecoder ? {tiledDecoder:true} : {}),
      ...(wavDirectory ? { wavDirectory } : {}),
      ...ACCEPTED_SCALES,
      ...SESSION_OPTIONS,
      runtimeLibrary: RUNTIME_LIBRARY,
    },
  };
}

/** One loaded voice at a time, as before: loading another voice unloads the current one first. */
export function createQvacVoice(api: QvacSpeech) {
  let modelId: string | undefined;
  let key = '';
  async function close(): Promise<void> {
    if (!modelId) return;
    const loaded = modelId;
    modelId = undefined;
    key = '';
    // The worker is shared with the tutor model. Never let a voice unload shut it down.
    await api.unloadModel({ modelId: loaded, autoClose: false });
  }
  return {
    loadedKey: () => key,
    info() {
      if (!modelId || !api.invokePlugin) return Promise.resolve(null);
      return api.invokePlugin({ modelId, handler: 'voiceInfo', params: { modelId } }) as Promise<{
        backend: string; scales: number[]; load: { verifyMs: number; sessionMs: number; totalMs: number }
      }>;
    },
    async load(nextKey: string, options: ReturnType<typeof piperLoadOptions>): Promise<void> {
      await close();
      modelId = await api.loadModel(options);
      key = nextKey;
    },
    async renderFile(ids: number[], pauseMs: number, requestId: string, signal: AbortSignal): Promise<PiperFile | null> {
      if (signal.aborted) return null;
      if (!modelId || !api.invokePlugin) throw Error('QVAC voice file handler is unavailable');
      const loaded = modelId;
      const invoke = (handler: string, params: Record<string, unknown>) =>
        api.invokePlugin!({ modelId: loaded, handler, params: { modelId: loaded, requestId, ...params } });
      const cancel = () => { void invoke('cancelRequest', {}).catch(() => {}); };
      signal.addEventListener('abort', cancel);
      try {
        const result = await invoke('synthesizeToFile', { ids, pauseMs }) as PiperFile & { cancelled: boolean };
        if (result.cancelled) return null;
        if (!result.wavPath || !Number.isSafeInteger(result.samples) || result.samples < 1 ||
            result.sampleRate !== 22050) throw Error('Invalid QVAC voice file');
        return result;
      } catch (error) {
        if (modelId === loaded) await close().catch(() => {});
        throw error;
      } finally {
        signal.removeEventListener('abort', cancel);
      }
    },
    /** Phoneme ids in, 16-bit PCM out. The ids are sent exactly as the frontend produced them. */
    async synthesize(ids: readonly number[]): Promise<Int16Array> {
      if (!modelId) throw Error('Voice model is not loaded');
      let samples: number[];
      try {
        samples = await api.textToSpeech({
          modelId,
          text: JSON.stringify(ids),
          inputType: 'phoneme_ids',
          stream: false,
        }).buffer;
      } catch (error) {
        // A model id dies with its worker, and the worker is shared with the tutor. Forget this
        // session so the next request loads the voice again instead of failing until restart.
        await close().catch(() => {});
        throw error;
      }
      if (!samples.length) throw Error('Invalid voice output');
      const pcm = new Int16Array(samples.length);
      for (let i = 0; i < samples.length; i += 1) {
        const value = samples[i]!;
        if (!Number.isInteger(value) || value < -32768 || value > 32767) throw Error('Invalid voice output');
        pcm[i] = value;
      }
      return pcm;
    },
    close,
  };
}
