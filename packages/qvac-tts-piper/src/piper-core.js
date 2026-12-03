// Pure JavaScript core for Piper-family (VITS) voices. No Bare, Node or React Native
// APIs here, so the same code runs in the QVAC worker, in Metro and in unit tests.

export const PIPER_MODEL_TYPE = 'tts-piper'

/** Values accepted in the standard textToSpeech `inputType` field. */
export const INPUT_TYPES = Object.freeze({
  /** Plain text. Only valid for voices whose config says `phoneme_type: "text"`. */
  text: 'text',
  /** A phoneme string in the voice's own symbol set (for Piper: IPA code points). */
  phonemes: 'phonemes',
  /** Final model token ids as a JSON array, e.g. "[1,0,20,0,2]". Nothing is added. */
  phonemeIds: 'phoneme_ids'
})

/** The largest request the reference Hiraia runtime accepts (bundle/synthesize.py). */
export const DEFAULT_MAX_PHONEME_IDS = 2000

const BOS = '^'
const EOS = '$'
const PAD = '_'

function fail (message) {
  const error = new Error(message)
  error.code = 'PIPER_INVALID_INPUT'
  return error
}

function isIdList (value) {
  return Array.isArray(value) && value.length > 0 && value.every((n) => Number.isInteger(n) && n >= 0)
}

/**
 * Validate a Piper voice config (`<voice>.onnx.json`) and reduce it to what inference needs.
 * Unknown keys are ignored, so vendor extensions (for example Hiraia's `hiraia` block) pass.
 */
export function parseVoiceConfig (raw) {
  if (!raw || typeof raw !== 'object') throw fail('Piper voice config must be a JSON object')
  const sampleRate = raw.audio?.sample_rate
  if (!Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > 192000) {
    throw fail('Piper voice config: audio.sample_rate must be an integer between 8000 and 192000')
  }
  const map = raw.phoneme_id_map
  if (!map || typeof map !== 'object' || Array.isArray(map)) {
    throw fail('Piper voice config: phoneme_id_map is required')
  }
  const phonemeIdMap = new Map()
  let maxId = -1
  for (const [symbol, ids] of Object.entries(map)) {
    if (!isIdList(ids)) throw fail(`Piper voice config: phoneme_id_map entry for ${JSON.stringify(symbol)} is not a list of ids`)
    phonemeIdMap.set(symbol, ids)
    for (const id of ids) if (id > maxId) maxId = id
  }
  for (const required of [BOS, EOS, PAD]) {
    if (!phonemeIdMap.has(required)) throw fail(`Piper voice config: phoneme_id_map lacks the ${JSON.stringify(required)} symbol`)
  }
  const numSymbols = Number.isInteger(raw.num_symbols) ? raw.num_symbols : maxId + 1
  if (maxId >= numSymbols) throw fail('Piper voice config: phoneme_id_map refers to an id beyond num_symbols')
  const inference = raw.inference ?? {}
  const scale = (value, fallback, name, allowZero) => {
    const v = value === undefined ? fallback : value
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || (!allowZero && v === 0)) {
      throw fail(`Piper voice config: inference.${name} is not a valid scale`)
    }
    return v
  }
  const numSpeakers = Number.isInteger(raw.num_speakers) ? raw.num_speakers : 1
  return {
    sampleRate,
    phonemeIdMap,
    numSymbols,
    numSpeakers,
    phonemeType: typeof raw.phoneme_type === 'string' ? raw.phoneme_type : 'espeak',
    espeakVoice: typeof raw.espeak?.voice === 'string' ? raw.espeak.voice : undefined,
    languageCode: typeof raw.language?.code === 'string' ? raw.language.code : undefined,
    // Piper's own defaults when a config omits them.
    noiseScale: scale(inference.noise_scale, 0.667, 'noise_scale', true),
    lengthScale: scale(inference.length_scale, 1.0, 'length_scale', false),
    noiseW: scale(inference.noise_w, 0.8, 'noise_w', true)
  }
}

/**
 * Piper's phoneme-to-id rule: BOS, pad, then every phoneme followed by a pad, then EOS.
 * Phonemes are NFD code points, exactly as Piper and the Hiraia frontend emit them.
 * Unknown or reserved symbols are an error: silently dropping a phoneme changes what is said.
 */
export function phonemesToIds (phonemes, phonemeIdMap) {
  if (typeof phonemes !== 'string' || phonemes.length === 0) throw fail('Phoneme input is empty')
  const pad = phonemeIdMap.get(PAD)
  const ids = [...phonemeIdMap.get(BOS), ...pad]
  for (const symbol of phonemes.normalize('NFD')) {
    const mapped = phonemeIdMap.get(symbol)
    if (!mapped || symbol === BOS || symbol === EOS || symbol === PAD) {
      throw fail(`Unsupported or reserved phoneme ${JSON.stringify(symbol)} (U+${symbol.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')})`)
    }
    ids.push(...mapped, ...pad)
  }
  ids.push(...phonemeIdMap.get(EOS))
  return ids
}

/** Parse the `phoneme_ids` text form: a JSON array of non-negative integers. */
export function parsePhonemeIds (text, numSymbols) {
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    throw fail('inputType "phoneme_ids" expects a JSON array of integers')
  }
  if (!isIdList(parsed)) throw fail('inputType "phoneme_ids" expects a non-empty JSON array of non-negative integers')
  for (const id of parsed) {
    if (id >= numSymbols) throw fail(`Phoneme id ${id} is outside this voice's ${numSymbols} symbols`)
  }
  return parsed
}

/**
 * Turn a textToSpeech request into model token ids.
 * The plugin never guesses a pronunciation: a voice that needs an external phonemizer
 * (eSpeak, or a custom frontend) must be given phonemes or ids.
 */
export function requestToIds ({ inputType, text }, voice, maxIds = DEFAULT_MAX_PHONEME_IDS) {
  let ids
  if (inputType === INPUT_TYPES.phonemeIds) {
    ids = parsePhonemeIds(text, voice.numSymbols)
  } else if (inputType === INPUT_TYPES.phonemes) {
    ids = phonemesToIds(text, voice.phonemeIdMap)
  } else if (inputType === INPUT_TYPES.text) {
    if (voice.phonemeType !== 'text') {
      throw fail(
        `This voice uses phoneme_type "${voice.phonemeType}", which needs a phonemizer the plugin does not bundle. ` +
        'Phonemize in the application and call textToSpeech with inputType "phonemes" or "phoneme_ids".'
      )
    }
    // Piper "text" voices: lower-cased NFD code points are the phonemes.
    ids = phonemesToIds(text.toLowerCase(), voice.phonemeIdMap)
  } else {
    throw fail(`Unsupported inputType ${JSON.stringify(inputType)}; use "text", "phonemes" or "phoneme_ids"`)
  }
  if (ids.length > maxIds) throw fail(`Request has ${ids.length} phoneme ids; the limit is ${maxIds}. Split the text into shorter phrases.`)
  return ids
}

/**
 * Float waveform to 16-bit PCM, the sample format QVAC's textToSpeech returns.
 * Clamp, then scale by 0x8000 below zero and 0x7fff above, truncating toward zero.
 * This is the rule Hiraia's shipped WAV writer applies (packages/mobile/src/voice/wav.ts),
 * so the bytes written for a given waveform do not change. There is no peak normalisation.
 */
export function floatToInt16 (samples) {
  const out = new Int16Array(samples.length)
  for (let i = 0; i < samples.length; i += 1) {
    const x = samples[i]
    if (!Number.isFinite(x)) {
      const error = new Error('Voice model produced a non-finite sample')
      error.code = 'PIPER_INVALID_OUTPUT'
      throw error
    }
    const s = x < -1 ? -1 : x > 1 ? 1 : x
    out[i] = Math.trunc(s < 0 ? s * 0x8000 : s * 0x7fff)
  }
  return out
}

/** The three-element `scales` tensor Piper graphs take: noise, length, noise_w. */
export function scalesFor (voice, overrides = {}) {
  return new Float32Array([
    overrides.noiseScale ?? voice.noiseScale,
    overrides.lengthScale ?? voice.lengthScale,
    overrides.noiseW ?? voice.noiseW
  ])
}
