import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { build } from 'esbuild';

// Exercise the real eager playback coordinator. Device edges model Expo Android's
// separate module registry (remove) and native shared-object lifetime (release).
const stubs: Record<string, string> = {
  'expo-audio': `export const createAudioPlayer = () => globalThis.h.create(); export const setAudioModeAsync = async () => {};`,
  'expo-file-system': `export const Paths={cache:'cache'}; export class Directory {uri='file:///cache';create(){}list(){return []}} export class File {exists=false;constructor(_d,n){this.uri='file:///cache/'+n}create(){}write(){}delete(){}}`,
  './v05/runtime': `export const V05_RC=globalThis.h.rc; export const BUNDLED_V05=false; export const residentVoice=()=>"none"; export const prepareVoice=async()=>({model:'english-rc',sampleRate:22050,parts:globalThis.h.parts}); export const synthesizePrepared=()=>globalThis.h.synthesize();`,
  './v05/lessonAudio': `export const reserveLessonRenderer=()=>()=>{}; export const renderPlaybackFile=()=>{throw Error('unexpected file backend')};`,
  './v05/cardInput': `export const cardSpeechInput=t=>t;`,
  './v05/diagnostics': `export const voiceEvent=(event,detail)=>globalThis.h.events.push({event,detail}); export const inputDiagnostic=()=>({});`,
  './engine': `export const vocabFor=()=>({}); export const sampleRateFor=()=>22050; export const synthesize=()=>globalThis.h.synthesize();`,
  './chunk': `export const speechChunks=()=>globalThis.h.parts;`,
  './normalize': `export const normalizeForSpeech=t=>t;`,
  './tokenizer': `export const hasSpeakableText=()=>true;`,
  '../platform/mediaUri': `export const mediaUri=u=>u;`,
};
const bundle = await build({
  entryPoints: [new URL('../src/voice/player.ts', import.meta.url).pathname],
  bundle: true, write: false, platform: 'node', format: 'cjs', logLevel: 'silent',
  plugins: [{ name: 'device-edges', setup(b) {
    b.onResolve({ filter: /.*/ }, a => Object.hasOwn(stubs, a.path) ? { path: a.path, namespace: 'stub' } : undefined);
    b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({ contents: stubs[a.path], loader: 'js' }));
  } }],
});
const samples = () => new Float32Array(220);
function deferred() {
  let resolve!: (v: Float32Array) => void;
  const promise = new Promise<Float32Array>(r => { resolve = r; });
  return { promise, resolve: () => resolve(samples()) };
}
const tick = () => new Promise<void>(r => setImmediate(r));
async function until(check: () => boolean) {
  for (let i = 0; i < 100; i++) { if (check()) return; await tick(); }
  assert.ok(check(), 'expected playback state was not reached');
}
function fixture(count = 3, rc = true) {
  const registry = new Set<number>(), native = new Set<number>(), playing = new Set<number>();
  const players: any[] = [], events: any[] = [];
  const h = {
    rc,
    parts: Array.from({ length: count }, () => ({ ids: [1], text: 'Test.', pauseAfterMs: 0 })),
    events, synthesize: async () => samples(), playError: false, removeError: false,
    create() {
      const id = players.length; registry.add(id); native.add(id);
      const listeners = new Set<(s: { didJustFinish: boolean; playing?: boolean; currentTime?: number }) => void>();
      const p = { id, releases: 0, listeners,
        addListener(_event: string, fn: (s: { didJustFinish: boolean; playing?: boolean; currentTime?: number }) => void) { listeners.add(fn); return { remove: () => listeners.delete(fn) }; },
        play() { if (h.playError) throw Error('play failed'); assert.ok(native.has(id)); playing.add(id); queueMicrotask(() => { for (const fn of listeners) fn({didJustFinish:false, playing:true, currentTime:.05}); }); },
        pause() { playing.delete(id); },
        remove() { if (h.removeError) throw Error('remove failed'); registry.delete(id); },
        release() { p.releases++; assert.equal(p.releases, 1, 'native player released twice'); native.delete(id); playing.delete(id); },
        finish() { playing.delete(id); for (const fn of [...listeners]) fn({ didJustFinish: true }); },
      };
      players.push(p); return p;
    },
  };
  const module = { exports: {} };
  vm.runInNewContext(bundle.outputFiles[0]!.text, { module, exports: module.exports, h, console: { log() {}, warn() {} }, Float32Array, ArrayBuffer, DataView });
  const api = module.exports as typeof import('../src/voice/player');
  return { api, h, players, registry, native, playing,
    empty() { assert.equal(registry.size, 0); assert.equal(native.size, 0); assert.equal(playing.size, 0); assert.ok(players.every(p => p.listeners.size === 0)); },
  };
}

test('each completed eager clip releases both native resources and module bookkeeping', { timeout: 1500 }, async () => {
  const f = fixture(); const done = f.api.speak('Test.', 'english');
  await until(() => f.players.length === 3 && f.playing.has(0));
  for (let i = 0; i < 3; i++) {
    await until(() => f.playing.has(i)); f.players[i].finish(); await tick();
    assert.ok(!f.native.has(i), 'a finished clip must not retain its native player while the next clip runs');
  }
  await done; f.empty();
});

test('Stop settles active playback without a finish event and releases all prefetched clips', { timeout: 1500 }, async () => {
  const f = fixture(); let settled = false;
  const done = f.api.speak('Test.', 'english').then(() => { settled = true; });
  await until(() => f.players.length === 3 && f.playing.has(0));
  const late = [...f.players[0].listeners]; f.api.stop();
  await until(() => settled); await done; f.empty();
  for (const fn of late) fn({ didJustFinish: true }); f.api.stop(); f.empty();
  assert.ok(f.players.every(p => p.releases === 1));
});

test('canceling an unfinished synthesis never allocates or plays its late result', { timeout: 1500 }, async () => {
  const f = fixture(1), pending = deferred(); f.h.synthesize = () => pending.promise;
  const done = f.api.speak('Test.', 'english'); await tick(); f.api.stop(); pending.resolve();
  await done; assert.equal(f.players.length, 0); f.empty();
});

test('an old canceled utterance cannot release a newer utterance player', { timeout: 1500 }, async () => {
  const f = fixture(1), pending = deferred(); let calls = 0;
  f.h.synthesize = () => ++calls === 1 ? pending.promise : Promise.resolve(samples());
  const old = f.api.speak('Old.', 'english'); await until(() => calls === 1);
  const current = f.api.speak('New.', 'english'); await until(() => f.playing.has(0));
  pending.resolve(); await old; assert.ok(f.native.has(0)); assert.ok(f.playing.has(0));
  f.players[0].finish(); await current; f.empty();
});

test('a later synthesis failure cleans ready clips and prevents late prepared-player allocation', { timeout: 1500 }, async () => {
  const f = fixture(), pending = deferred(); let calls = 0;
  f.h.synthesize = () => { calls++; if (calls === 2) return Promise.reject(Error('synthesis failed')); return calls === 3 ? pending.promise : Promise.resolve(samples()); };
  const done = f.api.speak('Test.', 'english'); const rejected = assert.rejects(done, /synthesis failed/);
  await until(() => f.playing.has(0) && calls === 3); f.players[0].finish(); await rejected;
  pending.resolve(); await tick(); await tick(); assert.equal(f.players.length, 1); f.empty();
});

test('a playback failure rejects after releasing its prepared players', { timeout: 1500 }, async () => {
  const f = fixture(); f.h.playError = true;
  await assert.rejects(f.api.speak('Test.', 'english'), /play failed/); await tick(); f.empty();
});

test('a failed start callback still releases clips that have not begun playing', { timeout: 1500 }, async () => {
  const f = fixture();
  await assert.rejects(f.api.speak('Test.', 'english', () => { throw Error('start failed'); }), /start failed/);
  await tick(); f.empty();
});

test('a bookkeeping cleanup error cannot skip native release', { timeout: 1500 }, async () => {
  const f = fixture(1); const done = f.api.speak('Test.', 'english'); await until(() => f.playing.has(0));
  f.h.removeError = true; f.api.stop(); await done;
  assert.equal(f.native.size, 0); assert.equal(f.playing.size, 0);
  assert.ok(f.h.events.some(e => e.event === 'player_cleanup_error'));
});

for (const rc of [true, false]) {
  test(`repeated completed and canceled utterances retain no players (RC=${rc})`, { timeout: 2500 }, async () => {
    const f = fixture(2, rc);
    for (let cycle = 0; cycle < 30; cycle++) {
      const first = f.players.length;
      const done = f.api.speak('Test.', 'english');
      await until(() => f.players.length === first + 2 && f.playing.has(first));
      if (cycle % 2) f.api.stop();
      else {
        f.players[first].finish();
        await until(() => f.playing.has(first + 1));
        f.players[first + 1].finish();
      }
      await done; f.empty();
    }
    assert.equal(f.players.length, 60);
    assert.ok(f.players.every(p => p.releases === 1));
  });
}

test('recycling an unrelated card cannot stop the speaker that owns the current request', async () => {
  const f = fixture(1), owner = Symbol('visible card');
  const done = f.api.speak('Test.', 'english', undefined, undefined, owner);
  await until(() => f.playing.has(0));
  f.api.stop(Symbol('recycled neighbour'));
  assert.ok(f.playing.has(0));
  f.api.stop(owner);
  await done;
  f.empty();
});
