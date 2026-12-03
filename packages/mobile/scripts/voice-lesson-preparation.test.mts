import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { build } from 'esbuild';

test('stopping a claimed lesson cancels the render and keeps the mounted card from restarting it', async () => {
  const stubs: Record<string, string> = {
    'expo-file-system': 'export class File { exists=false; } export class Directory {} export const Paths={cache:"cache"};',
    '../../platform/filePath': 'export const fileUri=x=>x;',
    '../../assessment/hash': 'export const sha256=x=>x;',
    './cardInput': 'export const cardSpeechInput=x=>x;',
    './diagnostics': 'export const voiceEvent=()=>{};',
    './qvacSynth': 'export const ACCEPTED_SCALES={noiseScale:.667,lengthScale:1,noiseW:.8};',
    './data.json': 'export default {models:{filipino:{sha256:"fixture",sampleRate:22050}}};',
    './runtime': `export const BUNDLED_V05=true,canPrepareSpeech=async()=>true,warmAllowed=()=>true,
      setWarmAllowed=()=>{},restorePreferredVoice=async()=>{},piperDirectory=()=>"voice",
      prepareVoice=async()=>({model:"filipino",parts:[{ids:[1,2]}]}),renderPiperFile=h.render;`,
  };
  const bundle = await build({
    entryPoints: [fileURLToPath(new URL('../src/voice/v05/lessonAudio.ts', import.meta.url))],
    bundle: true, format: 'cjs', platform: 'node', write: false,
    plugins: [{ name: 'lesson-edges', setup(b) {
      b.onResolve({filter: /.*/}, a => a.path in stubs ? {path:a.path, namespace:'fixture'} : undefined);
      b.onLoad({filter: /.*/, namespace:'fixture'}, a => ({contents:stubs[a.path]}));
    }}],
  });
  const renderSignals: AbortSignal[] = [];
  const started = Promise.withResolvers<void>();
  const render = (...args: unknown[]) => {
    const signal = args.at(-1) as AbortSignal;
    renderSignals.push(signal);
    started.resolve();
    return new Promise(resolve => signal.addEventListener('abort', () => resolve(null), {once:true}));
  };
  const context = { module:{exports:{} as any}, h:{render}, AbortController, setTimeout, clearTimeout, setInterval, clearInterval };
  vm.runInNewContext(bundle.outputFiles[0]!.text, context);
  const { primeLessonAudio, reserveLessonRenderer, renderPlaybackFile } = context.module.exports;
  const dispose = primeLessonAudio('lesson', 'tagalog');
  try {
    await started.promise;
    const release = reserveLessonRenderer();
    const playback = new AbortController();
    const ready = renderPlaybackFile({ids:[1,2]}, 'filipino', 0, true, playback.signal, {});
    playback.abort();
    assert.equal(await ready, null);
    release();
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(renderSignals.length, 1);
    assert.equal(renderSignals[0]?.aborted, true);
  } finally { dispose(); }
});
