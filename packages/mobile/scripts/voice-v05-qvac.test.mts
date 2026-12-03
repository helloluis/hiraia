import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import path from 'node:path';
import {createQvacVoice,piperLoadOptions,ACCEPTED_SCALES,SESSION_OPTIONS,PIPER_MODEL_TYPE,RUNTIME_LIBRARY,type QvacSpeech} from '../src/voice/v05/qvacSynth.ts';
import {encodeWav} from '../src/voice/wav.ts';

const data=JSON.parse(readFileSync(new URL('../src/voice/v05/data.json',import.meta.url),'utf8'));
const config=JSON.parse(readFileSync(new URL('../qvac.config.json',import.meta.url),'utf8'));

function fakeSdk(samples:number[]=[0,1,-1,32767,-32768]) {
 const calls:any[]=[];let next=1;
 const api:QvacSpeech={
  async loadModel(options){calls.push(['loadModel',options]);return 'model-'+next++;},
  async unloadModel(options){calls.push(['unloadModel',options]);},
  textToSpeech(params){calls.push(['textToSpeech',params]);return {buffer:Promise.resolve(samples)};},
 };
 return {api,calls};
}

test('the worker bundle registers the Piper speech plugin beside the tutor plugins',()=>{
 assert.deepEqual(config.plugins,['@qvac/sdk/llamacpp-completion/plugin','@qvac/sdk/llamacpp-embedding/plugin','qvac-tts-piper/native/plugin']);
});

test('the SDK Expo configuration is the Android-scoped one, listed after the addon linker',()=>{
 const app=JSON.parse(readFileSync(new URL('../app.json',import.meta.url),'utf8')).expo;
 const names=app.plugins.map((p:unknown)=>Array.isArray(p)?p[0]:p);
 assert.ok(!names.includes('@qvac/sdk/expo-plugin'),'the SDK plugin would demand iOS binaries for the Android-only voice runner');
 const linker=names.indexOf('./plugins/withQvacAddons.js'),sdk=names.indexOf('./plugins/withQvacSdkAndroid.js');
 assert.ok(linker>=0&&sdk===linker+1,'withQvacSdkAndroid must directly follow withQvacAddons');
 const require=createRequire(import.meta.url);
 const plugin=require('../plugins/withQvacSdkAndroid.js');
 assert.deepEqual(plugin.BUNDLE_HOSTS,['android-arm64','ios-arm64','ios-arm64-simulator','ios-x64-simulator']);
 assert.deepEqual(plugin.VERIFY_HOSTS,['android-arm64']);
 assert.deepEqual(plugin.DEFERRED_MODULES,['expo-file-system','react-native-bare-kit']);
 assert.equal(plugin.BUILD_PROPERTIES.android.ndkVersion,'29.0.14206865');
});

test('the SDK plugin files mirrored by withQvacSdkAndroid are the reviewed ones',()=>{
 // withQvacSdkAndroid.js repeats the composition in withQvacSDK.js and the bundle step in
 // withMobileBundle.js, and copies the SDK's Gradle linker patch. A different SDK build must be
 // compared with it before these pins move.
 const require=createRequire(import.meta.url);
 const plugins=path.dirname(require.resolve('@qvac/sdk/expo-plugin'));
 const sdk=path.resolve(plugins,'../../..');
 assert.equal(JSON.parse(readFileSync(path.join(sdk,'package.json'),'utf8')).version,'0.17.1');
 const sha=(file:string)=>createHash('sha256').update(readFileSync(file)).digest('hex');
 assert.equal(sha(path.join(plugins,'withQvacSDK.js')),'a60b99ab8dbf86e00f1bd7c99d39a06859656fd863b38a4cd204d3bf4940e4a2');
 assert.equal(sha(path.join(plugins,'withMobileBundle.js')),'5ae1ed04972cdef32644dc8a2722a2a8fdd324ff18953e1d8ff7ef494ffa4bbb');
 assert.equal(sha(path.join(sdk,'expo/plugins/patches/android-link.mjs')),'0afe8963f0c57f8919228ff9fe9e96bbaceb274097aaf2a946bae5f386f8bd38');
});

test('load options carry the accepted scales, the previous session settings and the shipped phoneme map',()=>{
 const o=piperLoadOptions('/files/voices/filipino/model.onnx',data.models.filipino.sampleRate,data.map);
 assert.equal(o.modelType,PIPER_MODEL_TYPE);assert.equal(o.modelType,'tts-piper');
 assert.equal(o.modelSrc,'/files/voices/filipino/model.onnx');
 assert.deepEqual([o.modelConfig.noiseScale,o.modelConfig.lengthScale,o.modelConfig.noiseW],[0.667,1,0.8]);
 assert.deepEqual(ACCEPTED_SCALES,{noiseScale:0.667,lengthScale:1,noiseW:0.8});
 assert.deepEqual(SESSION_OPTIONS,{threads:2,interOpThreads:1,graphOptimization:'all'});
 assert.deepEqual([o.modelConfig.threads,o.modelConfig.interOpThreads,o.modelConfig.graphOptimization],[2,1,'all']);
 assert.equal(o.modelConfig.runtimeLibrary,'libonnxruntime.so');assert.equal(RUNTIME_LIBRARY,'libonnxruntime.so');
 assert.equal(o.modelConfig.voiceConfig.audio.sample_rate,22050);
 assert.equal(o.modelConfig.voiceConfig.num_symbols,256);
 assert.equal(o.modelConfig.voiceConfig.phoneme_id_map,data.map.phoneme_id_map);
 assert.equal(Object.keys(o.modelConfig.voiceConfig.phoneme_id_map).length,157);
});

test('phoneme ids reach the speech API unchanged, as one non-streaming request',async()=>{
 const {api,calls}=fakeSdk();const voice=createQvacVoice(api);
 await voice.load('filipino:abc',piperLoadOptions('/m.onnx',22050,data.map));
 const ids=[1,0,14,0,44,0,2];
 const pcm=await voice.synthesize(ids);
 assert.deepEqual(calls[1],['textToSpeech',{modelId:'model-1',text:'[1,0,14,0,44,0,2]',inputType:'phoneme_ids',stream:false}]);
 assert.ok(pcm instanceof Int16Array);assert.deepEqual(Array.from(pcm),[0,1,-1,32767,-32768]);
 assert.equal(voice.loadedKey(),'filipino:abc');
});

test('one voice at a time: loading another voice unloads the first without closing the shared worker',async()=>{
 const {api,calls}=fakeSdk();const voice=createQvacVoice(api);
 await voice.load('english-rc:1',piperLoadOptions('/en.onnx',22050,data.map));
 await voice.load('filipino:2',piperLoadOptions('/tl.onnx',22050,data.map));
 assert.deepEqual(calls.map(c=>c[0]),['loadModel','unloadModel','loadModel']);
 assert.deepEqual(calls[1][1],{modelId:'model-1',autoClose:false});
 assert.equal(voice.loadedKey(),'filipino:2');
 await voice.close();await voice.close();
 assert.deepEqual(calls.at(-1),['unloadModel',{modelId:'model-2',autoClose:false}]);
 assert.equal(calls.filter(c=>c[0]==='unloadModel').length,2);
 assert.equal(voice.loadedKey(),'');
});

test('fails closed: no model, empty audio and out-of-range samples are errors',async()=>{
 await assert.rejects(()=>createQvacVoice(fakeSdk().api).synthesize([1,0,2]),/not loaded/);
 for(const bad of [[],[0.5],[40000],[NaN]]){
  const voice=createQvacVoice(fakeSdk(bad as number[]).api);
  await voice.load('k',piperLoadOptions('/m.onnx',22050,data.map));
  await assert.rejects(()=>voice.synthesize([1,0,2]),/Invalid voice output/);
 }
});

test('a failed request forgets the session, so the next request loads the voice again',async()=>{
 const {api,calls}=fakeSdk();const voice=createQvacVoice(api);
 await voice.load('filipino:1',piperLoadOptions('/tl.onnx',22050,data.map));
 const working=api.textToSpeech;
 api.textToSpeech=()=>({buffer:Promise.reject(Error('MODEL_NOT_FOUND'))});
 await assert.rejects(()=>voice.synthesize([1,0,2]),/MODEL_NOT_FOUND/);
 assert.equal(voice.loadedKey(),'');
 assert.deepEqual(calls.at(-1),['unloadModel',{modelId:'model-1',autoClose:false}]);
 // The unload itself may fail when the worker was restarted; the original error still surfaces.
 await voice.load('filipino:1',piperLoadOptions('/tl.onnx',22050,data.map));
 api.unloadModel=async()=>{throw Error('gone');};
 await assert.rejects(()=>voice.synthesize([1,0,2]),/MODEL_NOT_FOUND/);
 assert.equal(voice.loadedKey(),'');
 api.textToSpeech=working;
 await voice.load('filipino:1',piperLoadOptions('/tl.onnx',22050,data.map));
 assert.deepEqual(Array.from(await voice.synthesize([1,0,2])),[0,1,-1,32767,-32768]);
});

test('a failed load leaves no voice marked as loaded',async()=>{
 const {api}=fakeSdk();api.loadModel=async()=>{throw Error('disk');};
 const voice=createQvacVoice(api);
 await assert.rejects(()=>voice.load('k',piperLoadOptions('/m.onnx',22050,data.map)),/disk/);
 assert.equal(voice.loadedKey(),'');
});

test('WAV writer: 16-bit input is written unchanged and equals the float path for the same waveform',()=>{
 const floats=new Float32Array(4096);let seed=7;
 for(let i=0;i<floats.length;i++){seed=(seed*1103515245+12345)&0x7fffffff;floats[i]=(seed/0x7fffffff)*2.4-1.2;}
 const fromFloat=encodeWav(floats,22050,180);
 // The plugin's conversion rule, applied here to the same floats.
 const pcm=new Int16Array(floats.length);
 for(let i=0;i<floats.length;i++){const s=Math.max(-1,Math.min(1,floats[i]!));pcm[i]=Math.trunc(s<0?s*0x8000:s*0x7fff);}
 const fromPcm=encodeWav(pcm,22050,180);
 assert.equal(Buffer.compare(Buffer.from(fromFloat),Buffer.from(fromPcm)),0);
 assert.equal(fromPcm.length,44+(pcm.length+Math.round(22050*0.18))*2);
 assert.deepEqual(Array.from(fromPcm.slice(-8)),[0,0,0,0,0,0,0,0]);
});
