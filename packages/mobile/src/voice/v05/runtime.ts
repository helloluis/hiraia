import { requireOptionalNativeModule } from 'expo-modules-core';
import Constants from 'expo-constants';
import { InferenceSession, Tensor } from 'onnxruntime-react-native';
import { loadModel, unloadModel, textToSpeech } from '@qvac/sdk';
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
const qvacVoice = createQvacVoice({ loadModel, unloadModel, textToSpeech } as unknown as QvacSpeech);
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
export async function synthesizePrepared(part:{ids:number[]}, model:Model):Promise<Float32Array|Int16Array> {
 if(BUNDLED_V05 && model.endsWith('-r0')) throw Error('R0 voices are unavailable in this edition');
 const work=line.then(async()=>{
  const meta=data.models[model]; const key=model+':'+meta.sha256;
  if(meta.piper) {
   // One voice session at a time, as before: an R0 session is released before a QVAC voice loads.
   if(session) { await session.release();voiceEvent('model_release',{key:sessionKey});session=undefined;sessionKey=''; }
   if(key!==qvacVoice.loadedKey()) {
    const previous=qvacVoice.loadedKey();
    const start=Date.now();const path=await native!.modelPath(model);
    if(!path)throw Error('Download the voice in Settings first');
    await native!.verifyModel(path,model); // streams SHA-256 before each new session
    await qvacVoice.load(key,piperLoadOptions(path,meta.sampleRate,data.map));
    if(previous)voiceEvent('model_release',{key:previous});
    voiceEvent('model_session', { model, hash: meta.sha256, initMs: Date.now()-start, runtime: 'qvac' });
    console.log(`[voice-v05] model=${model} runtime=qvac initMs=${Date.now()-start} hash=${meta.sha256}`);
   }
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
 });line=work.catch(()=>{});return work;
}
export async function closeVoice() {
 await line;
 if(session){await session.release();voiceEvent('model_release',{key:sessionKey});}session=undefined;sessionKey='';
 if(qvacVoice.loadedKey()){const key=qvacVoice.loadedKey();await qvacVoice.close();voiceEvent('model_release',{key});}
}
export const voiceMemory = ()=>native!.memory();

export type DownloadState = {phase:string;bytes:number;total:number;error:string};
let downloads: Record<string,DownloadState> = {};
export const downloadSnapshot = () => downloads;
export function refreshDownloadProgress() { downloads=native!.downloadStatus();listeners.forEach(fn=>fn()); }
export async function inspectDownloads() { downloads=await native!.inspectDownloads();listeners.forEach(fn=>fn()); }
export async function provisionModel(model:Model) {
 if(BUNDLED_V05) throw Error('Voices are included in this edition');
 const timer=setInterval(refreshDownloadProgress,300);
 try {await native!.downloadModel(model);} finally {clearInterval(timer);refreshDownloadProgress();}
}
export function pauseDownload() {native!.pauseDownload();}
export const selectedVoiceReady = (language:Language) => downloads[modelFor(language)]?.phase === 'ready';
