import { requireOptionalNativeModule } from 'expo-modules-core';
import { Directory, Paths } from 'expo-file-system';
import { nativeFilePath } from '../../platform/filePath';
import { memorySnapshot } from '../../platform/memory';
import Constants from 'expo-constants';
import { InferenceSession, Tensor } from 'onnxruntime-react-native';
import { loadModel, unloadModel, textToSpeech, invokePlugin } from '@qvac/sdk';
import { getSetting, setSetting } from '../../db/repo';
import { bindPhonemizer, prepare } from './frontend';
import data from './data.json';
import type { Language } from '@hiraia/shared';
import { voiceEvent, inputDiagnostic } from './diagnostics';
import { reviewedCardHints } from './cardPronunciation';
import { createQvacVoice, piperLoadOptions, type QvacSpeech } from './qvacSynth';

export const V05_RC = Constants.expoConfig?.extra?.voiceReleaseCandidate === true;
/** v0.5.1 includes the accepted expanded-mini voices; historical R0 choices are ignored. */
export const BUNDLED_V05 = V05_RC && Constants.expoConfig?.extra?.voiceBundled === true;
const native = requireOptionalNativeModule('HiraiaVoice');
export type Model = keyof typeof data.models;
let initialized: Promise<unknown> | undefined;
let session: InferenceSession | undefined, sessionKey = '';
let line: Promise<unknown> = Promise.resolve();
// The expanded-mini (Piper) voices run in the QVAC worker through the SDK's speech API.
// The R0 voices, where an edition still allows them, keep the in-app ONNX session below.
const qvacVoice = createQvacVoice({ loadModel, unloadModel, textToSpeech, invokePlugin } as unknown as QvacSpeech);
let hasBootstrappedVoice = false;
const selections: Record<string, boolean> = {};
const listeners = new Set<() => void>();
export const subscribeVoiceChoice = (fn:()=>void) => { listeners.add(fn); return ()=>{listeners.delete(fn);}; };
export function modelFor(language:Language): Model {
 return language === 'english' ? (!BUNDLED_V05 && selections[language] ? 'english-r0' : 'english-rc') : (!BUNDLED_V05 && selections[language] ? 'filipino-r0' : 'filipino');
}
export async function loadVoiceChoice(language:Language) {
 if(BUNDLED_V05) return;
 selections[language] = await getSetting('v05-voice-r0-'+language) === 'true'; listeners.forEach(fn=>fn());
}
export async function chooseRollback(language:Language, r0:boolean) {
 if(BUNDLED_V05) throw Error('This edition uses the included expanded-mini voices');
 await setSetting('v05-voice-r0-'+language,String(r0)); selections[language]=r0; listeners.forEach(fn=>fn());
}
export async function initialize() {
 if(!initialized) initialized=native!.initialize().then((result:unknown)=>{bindPhonemizer((text)=>native!.phonemes(text)); console.log('[voice-v05] init',JSON.stringify(result));}).catch((e:unknown)=>{initialized=undefined;throw e;});
 await initialized;
}
export async function prepareVoice(text:string,language:Language, options:any={}) {
 await loadVoiceChoice(language); await initialize();
 const model=modelFor(language);
 const hints=options.cardContext?reviewedCardHints(text,language,model,options.cardContext):undefined;
 if(options.cardContext)voiceEvent('reviewed_card_pronunciation',{cardId:options.cardContext.cardId,
  field:options.cardContext.field,applied:hints!.length,acceptedWavSha256:hints?.[0]?.acceptedWavSha256??''});
 return prepare(text,model,hints?{...options,pronunciationOverrides:hints}:options);
}
export function rateFor(language:Language) { return data.models[modelFor(language)].sampleRate; }
function queued<T>(fn: () => Promise<T>): Promise<T> {
 const result = line.then(fn);
 line = result.catch(() => {});
 return result;
}
export const piperDirectory = () => new Directory(Paths.cache, 'qvac-speech');
async function loadPiper(model: Model) {
 const meta = data.models[model];
 const key = model + ':' + meta.sha256;
 if (session) {
  await session.release();
  voiceEvent('model_release', {key:sessionKey});
  session = undefined; sessionKey = '';
 }
 const previous = qvacVoice.loadedKey();
 if (previous === key) return;
 const start = Date.now();
 const path = await native!.modelPath(model);
 if (!path) throw Error('Download the voice in Settings first');
 // Bundled modelPath materializes the pinned file and validates the identity and SHA-256 of the selected assets.
 if (!BUNDLED_V05) await native!.verifyModel(path, model);
 const verified = Date.now();
 await qvacVoice.load(key, piperLoadOptions(path, meta.sampleRate, data.map, nativeFilePath(piperDirectory().uri), BUNDLED_V05));
 hasBootstrappedVoice = true;
 if (previous) voiceEvent('model_release', {key:previous});
 void qvacVoice.info().then(info => {
  if (info) voiceEvent('qvac_session_info', {model, backend:info.backend, scales:info.scales.join(','),
   workerVerifyMs:info.load.verifyMs, workerSessionMs:info.load.sessionMs, workerTotalMs:info.load.totalMs});
 }).catch(() => {});
 voiceEvent('model_session', {model, hash:meta.sha256, runtime:'qvac', initMs:Date.now()-start,
  verifyMs:verified-start, loadMs:Date.now()-verified});
}
let preparationAllowed = false;
export function setWarmAllowed(allowed: boolean) {
 preparationAllowed = allowed;
 if (!allowed) warmSequence++;
}
export const warmAllowed = () => preparationAllowed;
export function onVoiceMemoryPressure(listener: () => void): { remove(): void } | undefined {
 return native?.addListener?.('onVoiceMemoryPressure', listener);
}
export async function canPrepareSpeech(phase: 'model' | 'render' = 'render') {
 if (!preparationAllowed) return false;
 const m = await memorySnapshot().catch(() => null);
 // Above Android's own low-memory threshold, keep 900 MiB for a cold bootstrap
 // and 550 MiB for inference with a loaded voice. Model-only reentry reserves
 // 700 MiB after a successful bootstrap (measured cold ARM growth <460 MiB).
 const reserveMiB = qvacVoice.loadedKey() ? 550 : phase === 'model' && hasBootstrappedVoice ? 700 : 900;
 const allowed = !!m && !m.lowMemory && !m.lowRamDevice && m.availableBytes > m.thresholdBytes + reserveMiB * 1024 ** 2;
 if (!allowed && phase === 'model') voiceEvent('silent_voice_memory_deferred', {
  reserveMiB, headroomMiB: m ? Math.floor((m.availableBytes-m.thresholdBytes)/1024**2) : -1,
  lowMemory: m?.lowMemory ?? true, lowRam: m?.lowRamDevice ?? true,
 });
 return allowed;
}
let warmSequence = 0;
let preferredLanguage: Language | undefined;
export const residentVoice = () => qvacVoice.loadedKey().split(':')[0] || 'none';
export const preferVoice = (language: Language) => { preferredLanguage = language; };
export async function restorePreferredVoice() {
 const target = preferredLanguage;
 if (!target || target === 'cebuano' || residentVoice() === modelFor(target)) return;
 await queued(async () => {
  if (target === preferredLanguage && await canPrepareSpeech('model') && residentVoice() !== modelFor(target)) {
   await loadPiper(modelFor(target));
   voiceEvent('silent_voice_restored', { language: target, model: modelFor(target) });
  }
 });
}
export async function warmPiper(language: Language) {
 const seq = ++warmSequence;
 if (!BUNDLED_V05 || language === 'cebuano' || !(await canPrepareSpeech('model'))) return;
 await queued(async () => {
  if (seq === warmSequence && await canPrepareSpeech('model')) {
   await loadPiper(modelFor(language));
   voiceEvent('silent_voice_ready', { language, model: modelFor(language) });
  }
 });
}
export function renderPiperFile(part: {ids:number[]}, model: Model, pauseMs: number, requestId: string, signal: AbortSignal) {
 return queued(async () => {
  if (signal.aborted) return null;
  await loadPiper(model);
  if (signal.aborted) return null;
  voiceEvent('synthesis_input', {model, tokens:part.ids.length, ...inputDiagnostic(JSON.stringify(part.ids))});
  const start = Date.now();
  const result = await qvacVoice.renderFile(part.ids, pauseMs, requestId, signal);
  if (result) voiceEvent('worker_wav', {model, requestId, workerMs:result.elapsedMs, roundTripMs:Date.now()-start,
   samples:result.samples});
  return result;
 });
}
export async function synthesizePrepared(part:{ids:number[]}, model:Model):Promise<Float32Array|Int16Array> {
 if(BUNDLED_V05 && model.endsWith('-r0')) throw Error('R0 voices are unavailable in this edition');
 return queued(async()=>{
  const meta=data.models[model]; const key=model+':'+meta.sha256;
  if(meta.piper) {
   await loadPiper(model);
   voiceEvent('synthesis_input',{model,tokens:part.ids.length,...inputDiagnostic(JSON.stringify(part.ids))});
   try { return await qvacVoice.synthesize(part.ids); }
   catch(e) { voiceEvent('inference_error',{model,error:String(e),tokens:part.ids.length});throw e; }
  }
  if(qvacVoice.loadedKey()) { const previous=qvacVoice.loadedKey();await qvacVoice.close();voiceEvent('model_release',{key:previous}); }
  if(key!==sessionKey) {
   if(session) { await session.release();voiceEvent('model_release',{key:sessionKey});session=undefined;sessionKey=''; }
   const start=Date.now();const path=await native!.modelPath(model);
   if(!path)throw Error('Download the voice in Settings first');
   await native!.verifyModel(path,model); // streams SHA-256 before each new session
   session=await InferenceSession.create(path,{executionProviders:['cpu'],graphOptimizationLevel:'all',intraOpNumThreads:2,interOpNumThreads:1});sessionKey=key;
   voiceEvent('model_session', { model, hash: meta.sha256, initMs: Date.now()-start });
   console.log(`[voice-v05] model=${model} initMs=${Date.now()-start} hash=${meta.sha256}`);
  }
  voiceEvent('synthesis_input',{model,tokens:part.ids.length,...inputDiagnostic(JSON.stringify(part.ids))});
  const x=new Tensor('int64',BigInt64Array.from(part.ids,BigInt),[1,part.ids.length]);
  const feeds={input_ids:x,attention_mask:new Tensor('int64',new BigInt64Array(part.ids.length).fill(1n),[1,part.ids.length])};
  let out;
  try { out=await session!.run(feeds as any); }
  catch(e) { voiceEvent('inference_error',{model,error:String(e),tokens:part.ids.length});throw e; }
  const tensor=out[session!.outputNames[0]!]!;
  const samples=new Float32Array(tensor.data as Float32Array);
  if(!samples.length||samples.some(x=>!Number.isFinite(x)))throw Error('Invalid voice output');
  return samples;
 });
}
export function closeVoice(onlyWhileSuspended = false) {
 return queued(async () => {
 if (onlyWhileSuspended && preparationAllowed) return;
 if(session){await session.release();voiceEvent('model_release',{key:sessionKey});}session=undefined;sessionKey='';
 if(qvacVoice.loadedKey()){const key=qvacVoice.loadedKey();await qvacVoice.close();voiceEvent('model_release',{key});}
 });
}
export const voiceMemory = ()=>native!.memory();

export type DownloadState = {phase:string;bytes:number;total:number;error:string};
let downloads: Record<string,DownloadState> = {};
export const downloadSnapshot = () => downloads;
export function refreshDownloadProgress() { downloads=native!.downloadStatus();listeners.forEach(fn=>fn()); }
let bundledInspection: Promise<void> | undefined;
export function inspectDownloads() {
 if (BUNDLED_V05 && bundledInspection) return bundledInspection;
 const inspect = (async () => { downloads=await native!.inspectDownloads(); listeners.forEach(fn=>fn()); })();
 if (BUNDLED_V05) bundledInspection = inspect.catch(error => { bundledInspection = undefined; throw error; });
 return bundledInspection ?? inspect;
}
export async function provisionModel(model:Model) {
 if(BUNDLED_V05) throw Error('Voices are included in this edition');
 const timer=setInterval(refreshDownloadProgress,300);
 try {await native!.downloadModel(model);} finally {clearInterval(timer);refreshDownloadProgress();}
}
export function pauseDownload() {native!.pauseDownload();}
// Both signed bundled voices are available even while opportunistic warming is deferred.
export const selectedVoiceReady = (language: Language) =>
 BUNDLED_V05 ? language !== 'cebuano' : downloads[modelFor(language)]?.phase === 'ready';
