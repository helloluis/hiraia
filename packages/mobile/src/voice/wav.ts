/**
 * Wrap a model's float samples in a WAV header.
 *
 * The voice produces raw float32 PCM; every audio player on the platform wants a
 * container. WAV is the cheapest possible one — 44 bytes of header — and writing a
 * real file (rather than a data: URI) keeps a multi-megabyte base64 string off the
 * bridge and out of the JS heap.
 */

/**
 * 16-bit PCM WAV bytes for `samples`: floats expected in [-1, 1], or samples that are
 * already 16-bit PCM (the QVAC speech API returns those), which are written unchanged.
 */
export function encodeWav(samples: Float32Array | Int16Array, sampleRate: number, trailingSilenceMs = 0): Uint8Array {
  const silenceSamples = Math.round(sampleRate * Math.max(0, trailingSilenceMs) / 1000);
  const sampleCount = samples.length + silenceSamples;
  // The zero-initialized tail is real PCM silence: no JS timer to drift, and
  // stopping/swiping cancels it through the same audio player as the voice.
  const bytes = new Uint8Array(44 + sampleCount * 2);
  const view = new DataView(bytes.buffer);
  const ascii = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i += 1) view.setUint8(offset + i, s.charCodeAt(i));
  };

  ascii(0, 'RIFF');
  view.setUint32(4, 36 + sampleCount * 2, true);
  ascii(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); // fmt chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  ascii(36, 'data');
  view.setUint32(40, sampleCount * 2, true);

  if (samples instanceof Int16Array) {
    for (let i = 0; i < samples.length; i += 1) view.setInt16(44 + i * 2, samples[i]!, true);
    return bytes;
  }
  for (let i = 0; i < samples.length; i += 1) {
    // Clamp before scaling: a vocoder occasionally overshoots 1.0, and letting that
    // wrap around in int16 turns a loud syllable into a burst of noise.
    const s = Math.max(-1, Math.min(1, samples[i]!));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return bytes;
}
