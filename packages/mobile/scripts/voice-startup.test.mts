import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const stubs: Record<string, string> = {
  '@react-native-async-storage/async-storage': 'export default { getItem: async () => h.last, setItem: async (_, lang) => {h.last = lang} };',
  'react-native': `export const AppState = {currentState:'active',addEventListener:(_,fn)=>{h.background=fn;return {remove(){}}}};
export const InteractionManager={runAfterInteractions:fn=>{h.idle=fn;return {cancel(){h.idle=null}}}};`,
  '../../engine/modelDownload': 'export const hasActiveAssetTransfer=()=>h.transfer,subscribeAssetDownloads=h.subscribe;',
  '../../images/installer': 'export const imageDownloadStatus=()=>({phase:h.image}),subscribeImageDownloads=h.subscribe;',
  '../../store/cardStore': 'export const useCardStore={getState:()=>({asking:h.asking}),subscribe:h.subscribe};',
  '../../store/engineStore': 'export const useEngineStore={getState:()=>h.engine,subscribe:h.subscribe};',
  './diagnostics': 'export const voiceEvent=()=>{};',
  './lessonAudio': 'export const allowLessonPreparation=x=>{h.allowed=x};',
  './runtime': `export const canPrepareSpeech=async()=>h.memoryOK,closeVoice=async()=>{h.closed++},
initialize=async()=>{h.initialized++},inspectDownloads=async()=>{},warmPiper=async lang=>{h.warmed.push(lang)},
preferVoice=()=>{},onVoiceMemoryPressure=fn=>{h.pressure=fn;return {remove(){}}};`,
};
const module = await build({
  entryPoints: [fileURLToPath(new URL('../src/voice/v05/startup.ts', import.meta.url))],
  bundle: true, format: 'cjs', platform: 'node', write: false,
  plugins: [{name: 'edges', setup(b) {
    b.onResolve({filter: /.*/}, args => args.path in stubs ? {path: args.path, namespace:'stub'} : undefined);
    b.onLoad({filter: /.*/, namespace:'stub'}, a => ({contents: stubs[a.path]}));
  }}],
});
const flush = () => new Promise<void>(r => setImmediate(r));
function fixture(last: string | null) {
  const timers = new Map<number, { ms:number; fn:()=>void }>();
  const listeners = new Set<() => void>();
  let next = 0;
  const h = {
    last, engine:{language:null as string | null, readyStage:'idle'}, asking:false,
    image:'complete', transfer:false, memoryOK:true, allowed:false, initialized:0, closed:0,
    warmed:[] as string[], idle:null as (()=>void) | null, background:(_s:string)=>{}, pressure:()=>{},
    subscribe(fn:()=>void) { listeners.add(fn);return ()=>listeners.delete(fn); },
  };
  const context = {module:{exports:{} as any},h,
    setTimeout(fn:()=>void,ms:number){const id=++next;timers.set(id,{ms,fn});return id;},
    clearTimeout(id:number){timers.delete(id);}};
  vm.runInNewContext(module.outputFiles[0]!.text,context);
  const stop = context.module.exports.startVoiceWarmup();
  function fire(ms:number) {
    const row = [...timers.entries()].find(([,v])=>v.ms===ms);
    assert.ok(row, 'timer '+ms);timers.delete(row[0]);row[1].fn();
  }
  return {h, fire, stop, update:()=>listeners.forEach(f=>f())};
}

test('startup warms the previous voice after first paint and idle without a profile selection', async () => {
  const f=fixture('english');await flush();
  assert.deepEqual(f.h.warmed,[]);
  f.fire(160);assert.deepEqual(f.h.warmed,[]);
  f.h.idle!();await flush();
  assert.deepEqual(f.h.warmed,['english']);assert.equal(f.h.initialized,1);assert.equal(f.h.allowed,true);
  f.stop();
});

test('downloads, tutor inference and memory pressure defer warming and release the session', async () => {
  const f=fixture(null);await flush();
  f.h.transfer=true;f.update();
  assert.equal(f.h.closed,1);assert.equal(f.h.allowed,false);assert.deepEqual(f.h.warmed,[]);
  f.h.transfer=false;f.h.asking=true;f.update();assert.equal(f.h.allowed,false);
  f.h.asking=false;f.h.engine.language='tagalog';f.update();f.fire(160);f.h.idle!();await flush();
  assert.deepEqual(f.h.warmed,['tagalog']);
  f.h.pressure();assert.equal(f.h.allowed,false);
  f.h.memoryOK=false;f.fire(30000);f.fire(160);f.h.idle!();await flush();assert.deepEqual(f.h.warmed,['tagalog']);
  f.h.memoryOK=true;f.fire(5000);f.h.idle!();await flush();assert.deepEqual(f.h.warmed,['tagalog','tagalog']);
  f.h.background('background');assert.equal(f.h.closed,3);
  f.stop();
});
