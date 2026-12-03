/**
 * Reading a card aloud: phrase, synthesise EAGERLY, and play with punctuation pauses.
 *
 * Chunking (see ./chunk) is not a nicety. A whole card is 10-20 seconds of speech and the
 * model is not fast on a budget phone, so synthesising a card in one pass would mean a long
 * dead silence after the tap. Per-sentence, the first sound arrives after the first
 * sentence alone.
 *
 * Synthesis runs EAGERLY down the whole card — chunk 2 starts rendering the moment chunk 1
 * hands the CPU back, not when chunk 1 finishes PLAYING. On a phone where synthesis is
 * near real-time, the lazy one-ahead version left a silence between every pair of
 * sentences (audibly: a long gap between a question and its answer); eager synthesis gives
 * later chunks the whole playback time of earlier ones as head start. Each rendered clip is
 * also wrapped in its AudioPlayer AHEAD of time, so the hand-off between clips is a play()
 * call, not a file load.
 *
 * Deliberate punctuation pauses are silent PCM at the end of a clip. Synthesis keeps
 * running during those pauses; no extra timer or model token is needed.
 *
 * Only one read-aloud runs at a time. A second tap (or turning the page) cancels the one in
 * flight: `stop()` bumps a generation counter that every async step checks, so synthesis
 * already on the CPU finishes into the void instead of playing over the next card.
 *
 * Every stage logs under the `[voice]` tag with timings — these lines are how on-device
 * latency is measured over adb logcat (there is no other instrument on a release build),
 * so they are deliberately terse, greppable, and always on.
 */
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { Directory, File, Paths } from 'expo-file-system';

import type { Language } from '@hiraia/shared';

import { reserveLessonRenderer, renderPlaybackFile } from './v05/lessonAudio';
import { BUNDLED_V05, V05_RC, prepareVoice, residentVoice, synthesizePrepared } from './v05/runtime';
import { cardSpeechInput } from './v05/cardInput';
import type { CardVoiceContext } from './v05/cardPronunciation';
import { voiceEvent, inputDiagnostic } from './v05/diagnostics';
import { speechChunks } from './chunk';
import { sampleRateFor, synthesize, vocabFor } from './engine';
import { normalizeForSpeech } from './normalize';
import { hasSpeakableText } from './tokenizer';
import { encodeWav } from './wav';
import { mediaUri } from '../platform/mediaUri';

const TAG = '[voice]';
const dir = () => new Directory(Paths.cache, 'speech');

let generation = 0;
let speechOwner: symbol | undefined;
let player: AudioPlayer | null = null;
let finishPlayback: (() => void) | null = null;
const fileReleases = new Map<AudioPlayer, () => void>();
const preparedPlayers = new Map<AudioPlayer, number>();
let audioModeSet = false;
let rendering: AbortController | undefined;

function cleanupError(operation: string, error: unknown) {
  if (V05_RC) voiceEvent('player_cleanup_error', { operation, error: String(error) });
  else console.warn(`${TAG} ${operation} cleanup failed`, error);
}

function disposePlayer(clip: AudioPlayer) {
  const owner = preparedPlayers.get(clip);
  if (owner === undefined) return;
  preparedPlayers.delete(clip);
  if (V05_RC) voiceEvent('player_release', { generation: owner });
  // Expo Android remove() only unregisters the player. release() frees the native
  // SharedObject/ExoPlayer. Pause first so cancellation cannot leave audio playing.
  for (const operation of ['pause', 'remove', 'release'] as const) {
    try { clip[operation](); } catch (error) { cleanupError(operation, error); }
  }
  fileReleases.get(clip)?.();
  fileReleases.delete(clip);
}

function releaseCurrent() {
  if (finishPlayback) finishPlayback();
  else if (player) {
    const previous = player;
    player = null;
    disposePlayer(previous);
  }
}

function releaseGeneration(mine: number) {
  if (player && preparedPlayers.get(player) === mine) releaseCurrent();
  for (const [clip, owner] of preparedPlayers) if (owner === mine) disposePlayer(clip);
}

/** Cancel whatever is being read. Safe to call when nothing is playing. */
export function stop(owner?: symbol): void {
  if (owner !== undefined && owner !== speechOwner) return;
  speechOwner = undefined;
  if (V05_RC) voiceEvent('stop', { generation, activePlayer: player !== null });
  generation += 1;
  rendering?.abort();
  rendering = undefined;
  releaseCurrent();
  for (const clip of preparedPlayers.keys()) disposePlayer(clip);
}

/** A clip rendered and already wrapped in its (paused) player, waiting for its turn. */
interface Prepared {
  player: AudioPlayer;
  seconds: number;
  completion?:Promise<void>;
}

function prepare(samples: Float32Array | Int16Array, sampleRate: number, mine: number, i: number, pauseMs: number): Prepared {
  const root = dir();
  root.create({ intermediates: true, idempotent: true });
  // Unique per (utterance, chunk): clips of one card coexist, and the previous
  // utterance's files are swept when the next speak() starts, not reused in place.
  const file = new File(root, `u${mine}-${i}.wav`);
  if (file.exists) file.delete();
  file.create();
  file.write(encodeWav(samples, sampleRate, pauseMs));
  const clip = createAudioPlayer({ uri: mediaUri(file.uri) });
  preparedPlayers.set(clip, mine);
  return { player: clip, seconds: samples.length / sampleRate };
}

/** Sweep clips of finished utterances. Unlinking a file a stale player still holds is fine. */
function sweep(mine: number) {
  try {
    for (const entry of dir().list()) {
      if (entry instanceof File && !entry.name.startsWith(`u${mine}-`)) entry.delete();
    }
  } catch {
    /* a missing dir on first run is not a problem */
  }
}

function play(p: Prepared, mine: number, onStart?: () => void): Promise<void> {
  if (mine !== generation) {
    disposePlayer(p.player);
    return Promise.resolve();
  }
  releaseCurrent();
  return new Promise((resolve, reject) => {
    player = p.player;
    let settled = false;
    let started = false;
    let sub: { remove(): void } | undefined;
    const finish = (error?: unknown) => {
      if (settled) return;
      settled = true;
      if (finishPlayback === finish) finishPlayback = null;
      if (player === p.player) player = null;
      try { sub?.remove(); } catch (e) { cleanupError('listener', e); }
      disposePlayer(p.player);
      if (error !== undefined) reject(error);
      else resolve();
    };
    finishPlayback = finish;
    void p.completion?.catch(finish);
    try {
      sub = p.player.addListener('playbackStatusUpdate', (status) => {
        if (!settled && !started && ((status.playing && status.currentTime > 0) || status.didJustFinish)) {
          started = true;
          if (V05_RC) voiceEvent('playback_started', { generation: mine, position: status.currentTime });
          try { onStart?.(); } catch (error) { finish(error); return; }
        }
        if (status.didJustFinish && !settled) {
          if (V05_RC) voiceEvent('playback_finished', { generation: mine });
          finish();
        }
      });
      p.player.play();
      if (V05_RC) voiceEvent('play_requested', { generation: mine, seconds: p.seconds });
    } catch (error) { finish(error); }
  });
}

/**
 * Read `text` aloud in `language`. Resolves when the last chunk finishes or playback is
 * canceled; an in-flight native synthesis must still unwind. `onStart` fires when the
 * FIRST clip starts sounding — the UI switches from "working" to "speaking" on it, and the reading guide
 * takes it as its cue, so it must track real audio, not the tap.
 */
export async function speak(
  text: string,
  language: Language,
  onStart?: () => void,
  cardContext?: CardVoiceContext,
  owner?: symbol,
): Promise<void> {
  if (V05_RC) voiceEvent('utterance_start', { language, ...(BUNDLED_V05 ? { residentVoice: residentVoice() } : {}), ...inputDiagnostic(text) });
  try {
    await speakImpl(text, language, onStart, cardContext, owner);
    if (V05_RC) voiceEvent('utterance_return', { language });
  } catch (e) {
    if (V05_RC) voiceEvent('utterance_error', { language, error: String(e), ...inputDiagnostic(text) });
    throw e;
  }
}

async function speakImpl(text: string, language: Language, onStart?: () => void, cardContext?: CardVoiceContext, owner?: symbol): Promise<void> {
  stop();
  speechOwner = owner;
  const mine = generation;
  const controller = BUNDLED_V05 ? new AbortController() : undefined;
  rendering = controller;
  const vocab = vocabFor(language);
  if (!vocab) return;
  const candidate = V05_RC ? await prepareVoice(cardSpeechInput(text), language, {cardContext}) : null;
  if (V05_RC && candidate) voiceEvent('frontend_prepared', { model: candidate.model,
    parts: candidate.parts.length, tokens: candidate.parts.reduce((n,p)=>n+p.ids.length,0) });
  if(mine !== generation) return;
  const parts = candidate?.parts ?? speechChunks(normalizeForSpeech(text, language)).filter((p) => hasSpeakableText(p.text, vocab));
  if (!parts.length) return;
  console.log(`${TAG} speak lang=${language} chunks=${parts.length} "${text.slice(0, 32)}…"`);
  sweep(mine);

  if (!audioModeSet) {
    // Read-aloud is the point of the tap, so it should sound even with the ringer on
    // silent, and it should not stop whatever else the phone is playing forever.
    await setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'duckOthers' });
    audioModeSet = true;
  }

  const sampleRate = candidate?.sampleRate ?? sampleRateFor(language);

  // The synthesis line: strictly serial (the session shares two CPU threads; overlapping
  // runs just fight each other), but launched for the WHOLE card up front. prepared[i]
  // resolves when chunk i is rendered and its player is loaded.
  let line: Promise<unknown> = Promise.resolve();
  let closed = false;
  const resumePreparation = controller ? reserveLessonRenderer() : undefined;
  const prepared = parts.map((part, i) => {
    const step = line.then(async () => {
      if (closed || mine !== generation) return null;
      const s0 = Date.now();
      const pauseMs = i < parts.length - 1 ? part.pauseAfterMs : 0;
      let p: Prepared;
      let count: number;
      if (candidate && controller) {
        const root = dir();
        root.create({intermediates:true, idempotent:true});
        const file = new File(root, `u${mine}-${i}.wav`);
        const result = await renderPlaybackFile(candidate.parts[i]!, candidate.model, pauseMs, i === 0, controller.signal, file);
        if (!result) return null;
        if (closed || mine !== generation) { result.release?.(); return null; }
        count = result.samples;
        const clip = createAudioPlayer({uri:mediaUri(result.uri)}, {updateInterval:50});
        if (result.release) fileReleases.set(clip,result.release);
        void result.completion?.catch(() => {});
        preparedPlayers.set(clip, mine);
        p = {player:clip, seconds:count / sampleRate, completion:result.completion};
      } else {
        const samples = candidate ? await synthesizePrepared(candidate.parts[i]!, candidate.model) : await synthesize(part.text, language);
        if (closed || mine !== generation) return null;
        count = samples.length;
        p = prepare(samples, sampleRate, mine, i, pauseMs);
      }
      if (V05_RC) voiceEvent('chunk_ready', { generation: mine, chunk: i, samples: count,
        synthesisMs: Date.now()-s0, sampleRate });
      return p;
    });
    line = step.catch(() => null);
    return step;
  });

  if (resumePreparation) {
    void Promise.allSettled(prepared.map(async result => (await result)?.completion)).then(resumePreparation);
  }

  try {
    for (let i = 0; i < prepared.length; i += 1) {
      const waited = Date.now();
      const clip = await prepared[i]!;
      if (!clip || mine !== generation) return;
      if (i > 0 && Date.now() - waited > 60) console.log(`${TAG} GAP before chunk ${i + 1}: ${Date.now() - waited}ms`);
      await play(clip, mine, i === 0 ? onStart : undefined);
      if (mine !== generation) return;
    }

  } finally {
    closed = true;
    resumePreparation?.();
    if (rendering === controller) rendering = undefined;
    controller?.abort();
    releaseGeneration(mine);
  }
}
