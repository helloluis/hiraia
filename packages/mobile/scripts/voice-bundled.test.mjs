import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const temp = mkdtempSync(path.join(tmpdir(), 'hiraia-bundled-voice-'));
process.on('exit', () => rmSync(temp, { recursive: true, force: true }));
const require = createRequire(import.meta.url);
let sequence = 0;
async function load(entry, stubs) {
  const outfile = path.join(temp, `${sequence++}.cjs`);
  await build({ entryPoints: [path.resolve(import.meta.dirname, entry)], outfile, bundle: true, platform: 'node', format: 'cjs',
    plugins: [{ name: 'device-edges', setup(b) {
      b.onResolve({ filter: /.*/ }, args => {
        if (args.path in stubs) return { path: args.path, namespace: 'stub' };
        if (args.path === 'react') return { path: require.resolve('react'), external: true };
      });
      b.onLoad({ filter: /.*/, namespace: 'stub' }, args => ({ contents: stubs[args.path], loader: 'js' }));
    }}],
  });
  return require(outfile);
}

test('upgrade ignores a persisted R0 preference and cannot download or synthesize R0', async () => {
  const calls = [];
  globalThis.voiceCalls = calls;
  const runtime = await load('../src/voice/v05/runtime.ts', {
    'expo-constants': 'export default {expoConfig:{extra:{voiceReleaseCandidate:true,voiceBundled:true}}}',
    'expo-modules-core': 'export const requireOptionalNativeModule=()=>new Proxy({}, {get:(_,name)=>(...args)=>{globalThis.voiceCalls.push(name);throw Error("Unexpected native call")}})',
    'onnxruntime-react-native': 'export class Tensor {}; export const InferenceSession={}',
    '../../db/repo': 'export const getSetting=async()=>{globalThis.voiceCalls.push("readOldChoice");return "true"}; export const setSetting=async()=>{throw Error("Unexpected preference write")}',
    '../../platform/memory': 'export const memorySnapshot=async()=>null',
    'expo-file-system': 'export class Directory {};export const Paths={cache:"cache"}',
    '@qvac/sdk': 'export const loadModel=()=>{},unloadModel=()=>{},textToSpeech=()=>{},invokePlugin=()=>{}',
    './frontend': 'export const bindPhonemizer=()=>{};export const prepare=()=>{}',
    './cardPronunciation': 'export const reviewedCardHints=()=>[]',
  });
  for (const language of ['english', 'tagalog']) {
    await runtime.loadVoiceChoice(language);
    assert.equal(runtime.modelFor(language), language === 'english' ? 'english-rc' : 'filipino');
    assert.equal(runtime.rateFor(language), 22050);
    await assert.rejects(runtime.chooseRollback(language, true), /included expanded-mini/);
  }
  await assert.rejects(runtime.provisionModel('english-r0'), /included/);
  await assert.rejects(runtime.synthesizePrepared({ ids: [1] }, 'filipino-r0'), /unavailable/);
  assert.deepEqual(calls, [], 'no historical preference or network/native provisioning call');
});

test('silent warming keeps separate reserves for first load, model reentry and rendering', async () => {
  const mib = 1024 ** 2;
  const snapshot = { thresholdBytes: 216 * mib, lowMemory: false, lowRamDevice: false };
  const headroom = megabytes => { snapshot.availableBytes = snapshot.thresholdBytes + megabytes * mib; };
  globalThis.voiceMemoryFixture = snapshot;
  try {
    const runtime = await load('../src/voice/v05/runtime.ts', {
      'expo-constants': 'export default {expoConfig:{extra:{voiceReleaseCandidate:true,voiceBundled:true}}}',
      'expo-modules-core': 'export const requireOptionalNativeModule=()=>({modelPath:async()=>"/fixture/model.onnx"})',
      'expo-file-system': 'export class Directory {uri="file:///fixture/cache"};export const Paths={cache:"cache"}',
      'onnxruntime-react-native': 'export class Tensor {};export const InferenceSession={}',
      '../../platform/memory': 'export const memorySnapshot=async()=>globalThis.voiceMemoryFixture',
      '../../db/repo': 'export const getSetting=async()=>null,setSetting=async()=>{}',
      '@qvac/sdk': 'export const loadModel=async()=>"model",unloadModel=async()=>{},textToSpeech=()=>{},invokePlugin=async()=>null',
      './frontend': 'export const bindPhonemizer=()=>{},prepare=()=>{}',
      './cardPronunciation': 'export const reviewedCardHints=()=>[]',
    });
    runtime.setWarmAllowed(true);
    headroom(786);
    await runtime.warmPiper('tagalog');
    assert.equal(runtime.residentVoice(), 'none');
    assert.equal(await runtime.canPrepareSpeech(), false);
    headroom(1000);
    await runtime.warmPiper('tagalog');
    assert.equal(runtime.residentVoice(), 'filipino');
    await runtime.closeVoice();
    headroom(699);
    assert.equal(await runtime.canPrepareSpeech('model'), false);
    headroom(786);
    assert.equal(await runtime.canPrepareSpeech('model'), true);
    assert.equal(await runtime.canPrepareSpeech(), false);
    await runtime.warmPiper('english');
    assert.equal(runtime.residentVoice(), 'english-rc');
    assert.equal(await runtime.canPrepareSpeech(), true);
    headroom(549);
    assert.equal(await runtime.canPrepareSpeech(), false);
    headroom(1000);
    for (const flag of ['lowMemory', 'lowRamDevice']) {
      snapshot[flag] = true;
      assert.equal(await runtime.canPrepareSpeech('model'), false);
      assert.equal(await runtime.canPrepareSpeech(), false);
      snapshot[flag] = false;
    }
    runtime.setWarmAllowed(false);
    assert.equal(await runtime.canPrepareSpeech('model'), false);
    await runtime.closeVoice();
    assert.equal(runtime.residentVoice(), 'none');
  } finally {
    delete globalThis.voiceMemoryFixture;
  }
});

test('settings and onboarding render no voice download UI in the bundled edition', async () => {
  const { VoiceDownloads } = await load('../src/voice/VoiceDownloads.tsx', {
    './v05/runtime': 'export const V05_RC=true,BUNDLED_V05=true;',
    './v05/VoiceChoice': 'export const VoiceChoice=()=>{throw Error("Obsolete selector rendered")}',
    'react-native': 'export const Pressable="button",Text="span",View="div";',
    '../store/engineStore': 'export const useEngineStore=fn=>fn({language:"english"});',
    '../config/downloadStrings': 'export const downloadControlsCopy={},downloadStatusCopy={};',
    '../theme': 'export const card={},fonts={};',
    './catalog': 'export const voiceForLanguage=()=>({delivery:"download"});',
    './downloads': 'const state={};export const voiceDownloadStatus=()=>state;export const subscribeVoiceDownloads=()=>()=>{};export const setVoiceDownloadsEnabled=()=>{throw Error("Unexpected download")}',
  });
  // Neither surface may instantiate the obsolete selector or its download subscriptions.
  assert.equal(renderToStaticMarkup(React.createElement(VoiceDownloads)), '');
  assert.equal(renderToStaticMarkup(React.createElement(VoiceDownloads, { compact: true })), '');
});
