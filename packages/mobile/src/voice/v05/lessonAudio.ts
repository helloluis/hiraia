import { Directory, File, Paths } from 'expo-file-system';
import type { Language } from '@hiraia/shared';

import { sha256 } from '../../assessment/hash';
import { fileUri } from '../../platform/filePath';
import { cardSpeechInput } from './cardInput';
import type { CardVoiceContext } from './cardPronunciation';
import { ACCEPTED_SCALES } from './qvacSynth';
import { voiceEvent } from './diagnostics';
import data from './data.json';
import { BUNDLED_V05, canPrepareSpeech, setWarmAllowed, warmAllowed, restorePreferredVoice, prepareVoice, renderPiperFile, piperDirectory, type Model } from './runtime';

type Part = { ids: number[] };
type Clip = { file: File; samples: number; sampleRate: number };
type Source = { part: Part; model: Model; pauseMs: number; key?: string };
type Render = { id: string; source: Source; controller: AbortController; claimed: boolean; done: Promise<Clip | null> };
type Interest = { source: Source; priority: number };
type PlaybackFile = { samples: number; sampleRate: number; uri: string; completion?: Promise<void>; release?: () => void };

const cacheDir = () => new Directory(Paths.cache, 'lesson-speech-v1');
const maxBytes = 12 * 1024 * 1024;
const processId = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
const interests = new Map<symbol, Interest>();
let serial = 0;
let reservations = 0;
let revision = 0;
let restoreAfterPreparation = false;
const preparations = new Set<() => void>();
let pending: Render | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;

function cacheKey(part: Part, model: Model, pauseMs: number) {
  return sha256(JSON.stringify([data.models[model].sha256, ACCEPTED_SCALES, data.models[model].sampleRate, part.ids, pauseMs]));
}

function wavFrames(file: File): number {
  const handle = file.open();
  try {
    const header = handle.readBytes(44);
    if (header.length !== 44) return 0;
    const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
    if (view.getUint32(0) !== 0x52494646 || view.getUint32(36) !== 0x64617461 ||
        view.getUint32(24, true) !== 22050 || view.getUint16(34, true) !== 16) return 0;
    return view.getUint32(40, true) / 2;
  } finally { handle.close(); }
}

function cached(source: Source): Clip | null {
  if (!source.key) return null;
  const file = new File(cacheDir(), source.key + '.wav');
  if (!file.exists) return null;
  const sampleRate = data.models[source.model].sampleRate;
  const frames = wavFrames(file);
  const samples = frames - Math.round(sampleRate * source.pauseMs / 1000);
  if (file.size === 44 + 2 * frames && Number.isSafeInteger(samples) && samples > 0) return { file, samples, sampleRate };
  file.delete();
  return null;
}

function trimCache(keep: File) {
  const files = cacheDir().list().filter((f): f is File => f instanceof File && f.uri !== keep.uri);
  files.sort((a, b) => (b.modificationTime ?? 0) - (a.modificationTime ?? 0));
  let bytes = keep.size;
  for (const file of files) {
    bytes += file.size;
    if (!file.name.endsWith('.wav') || bytes > maxBytes) file.delete();
  }
}

function start(source: Source): Render {
  const id = processId + '-' + ++serial;
  const controller = new AbortController();
  const work: Render = { id, source, controller, claimed: false, done: Promise.resolve(null) };
  work.done = (async () => {
    const result = await renderPiperFile(source.part, source.model, source.pauseMs, id, controller.signal);
    if (!result) return null;
    const file = new File(fileUri(result.wavPath));
    if (controller.signal.aborted) { if (file.exists) file.delete(); return null; }
    if (source.key) {
      cacheDir().create({ intermediates: true, idempotent: true });
      const dest = new File(cacheDir(), source.key + '.wav');
      if (!dest.exists) {
        // The final name always denotes a complete file, even after process death.
        const staging = new File(cacheDir(), id + '.tmp');
        if (work.claimed) file.copy(staging);
        else file.move(staging);
        staging.move(dest);
      } else if (!work.claimed) file.delete();
      trimCache(dest);
      if (!work.claimed) return { file: dest, samples: result.samples, sampleRate: result.sampleRate };
    }
    return { file, samples: result.samples, sampleRate: result.sampleRate };
  })();
  return work;
}

// Only one speculative QVAC request runs. A visible card takes precedence over
// its known successor and over the other voiced language of the visible fact.
function schedule() {
  const mine = ++revision;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    void run().catch(error => voiceEvent('lesson_audio_prepare_failed', { error: String(error) }));
  }, 40);
  async function run() {
    timer = undefined;
    if (reservations || !warmAllowed()) return;
    const ordered = [...interests.entries()].sort(([, a], [, b]) => a.priority - b.priority);
    let next: Interest | undefined;
    for (const [token, interest] of ordered) {
      if (cached(interest.source)) { interests.delete(token); continue; }
      next = interest;
      break;
    }
    if (pending) {
      if (!pending.claimed && pending.source.key !== next?.source.key) pending.controller.abort();
      return;
    }
    if (!next) {
      if (restoreAfterPreparation) {
        restoreAfterPreparation = false;
        await restorePreferredVoice();
      }
      return;
    }
    if (!(await canPrepareSpeech()) || mine !== revision || reservations || pending) return;
    const work = start(next.source);
    pending = work;
    voiceEvent('lesson_audio_prepare', { model: work.source.model, key: work.source.key!, priority: next.priority });
    void work.done.catch(error => {
      if (!work.controller.signal.aborted) {
        voiceEvent('lesson_audio_prepare_failed', { error: String(error) });
        for (const [token, entry] of interests) if (entry.source.key === work.source.key) interests.delete(token);
      }
    }).finally(() => {
      if (pending === work) pending = undefined;
      if (!work.claimed) restoreAfterPreparation = true;
      schedule();
    });
  }
}

export function allowLessonPreparation(allowed: boolean) {
  setWarmAllowed(allowed);
  if (!allowed) {
    if (pending && !pending.claimed) pending.controller.abort();
    return;
  }
  for (const resume of preparations) resume();
  schedule();
}

export function primeLessonAudio(text: string, language: Language, context?: CardVoiceContext, priority = 0) {
  if (!BUNDLED_V05 || language === 'cebuano' || !text.trim()) return () => {};
  const token = Symbol('lesson');
  let disposed = false, running = false, registered = false;
  const register = async () => {
    if (running || registered || !warmAllowed()) return;
    running = true;
    try {
      if (!(await canPrepareSpeech()) || disposed || !warmAllowed()) return;
      const voice = await prepareVoice(cardSpeechInput(text.trim()), language, { cardContext: context });
      const part = voice.parts[0];
      if (disposed || !part) return;
      const pauseMs = voice.parts.length > 1 ? part.pauseAfterMs : 0;
      const source = { part, model: voice.model, pauseMs, key: cacheKey(part, voice.model, pauseMs) };
      interests.set(token, { source, priority });
      registered = true;
      schedule();
    } finally { running = false; }
  };
  const resume = () => { void register().catch(error => voiceEvent('lesson_audio_prepare_failed', { error: String(error) })); };
  preparations.add(resume);
  resume();
  return () => { disposed = true; preparations.delete(resume); interests.delete(token); schedule(); };
}

export function reserveLessonRenderer() {
  reservations++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    reservations--;
    schedule();
  };
}

export async function renderPlaybackFile(part: Part, model: Model, pauseMs: number, first: boolean,
  signal: AbortSignal, dest: File): Promise<PlaybackFile | null> {
  const key = first ? cacheKey(part, model, pauseMs) : undefined;
  const source = { part, model, pauseMs, key };
  const rate = data.models[model].sampleRate;
  const hit = cached(source);
  const warm = pending;
  if (warm && !warm.claimed && warm.source.key !== key) warm.controller.abort();
  if (signal.aborted) return null;
  if (hit) {
    voiceEvent('lesson_audio_hit', { model, key: key! });
    if (dest.exists) dest.delete();
    hit.file.copy(dest);
    return { samples: hit.samples, sampleRate: rate, uri: dest.uri };
  }
  const job = warm && !warm.claimed && key && warm.source.key === key && !warm.controller.signal.aborted ? warm : start(source);
  job.claimed = true;
  const cancel = () => {
    // Stop also withdraws the mounted card's interest in this exact passage.
    // A later tap can request it again without immediately restarting discarded work.
    for (const [token, interest] of interests) {
      if (interest.source.key === key) interests.delete(token);
    }
    job.controller.abort();
  };
  signal.addEventListener('abort', cancel);
  const partial = new File(piperDirectory(), job.id + '.wav.part');
  const final = new File(piperDirectory(), job.id + '.wav');
  let released = false, settled = false;
  const clean = () => { if (released && settled && final.exists) final.delete(); };
  const release = () => { released = true; clean(); };
  const done = job.done.then(clip => {
    if (!clip || signal.aborted) return null;
    if (dest.exists) dest.delete();
    clip.file.copy(dest);
    return { samples: clip.samples, sampleRate: rate, uri: dest.uri };
  }).finally(() => {
    settled = true;
    signal.removeEventListener('abort', cancel);
    clean();
  });
  let poll: ReturnType<typeof setInterval> | undefined;
  const prefix = new Promise<PlaybackFile>((resolve, reject) => {
    poll = setInterval(() => {
      try {
        if (!partial.exists || partial.size < 44 + 2048) return;
        const frames = wavFrames(partial);
        if (!frames) return;
        const samples = frames - Math.round(rate * pauseMs / 1000);
        voiceEvent('decoder_prefix', { model, requestId: job.id, samples, bufferedBytes: partial.size });
        resolve({ samples, sampleRate: rate, uri: 'content://com.hiraia.app.voice-stream/' + job.id,
          completion: done.then(() => {}), release });
      } catch (error) {
        // The writer may have renamed the complete file between stat and open.
        if (partial.exists) reject(error);
      }
    }, 16);
  });
  try {
    const ready = await Promise.race([done, prefix]);
    if (!ready || ready.uri === dest.uri || signal.aborted) release();
    return signal.aborted ? null : ready;
  } catch (error) { cancel(); release(); throw error; }
  finally { clearInterval(poll); }
}
