import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import path from 'node:path';
import { build } from 'esbuild';

// Exercise the actual session orchestration. Only OS, profile and native edges are fake.
async function harness(bound = true) {
  const state: any = {
    grants: false, requests: 0, discoveries: 0, listeners: [], timers: [],
    bindings: bound ? [{ scope: 'student-fixture-0001', class_id: 'class', public_key: 'key', class_name: 'QA', bound_at: 1, last_sync: 0, dropped: 0 }] : [],
  };
  state.request = async (list: string[]) => Object.fromEntries(list.map(p => [p, state.grants ? 'granted' : 'denied']));
  const stubs: Record<string, string> = {
    'react-native': `
      export const Platform = { OS: 'android', Version: 36 };
      export const AppState = { currentState: 'active', addEventListener(_t, fn) { state.listeners.push(fn); return { remove() {} }; } };
      state.focus = (s) => { AppState.currentState = s; for (const fn of state.listeners) fn(s); };
      export const PermissionsAndroid = {
        PERMISSIONS: Object.fromEntries(['ACCESS_FINE_LOCATION','BLUETOOTH_SCAN','BLUETOOTH_CONNECT','BLUETOOTH_ADVERTISE','NEARBY_WIFI_DEVICES'].map(p => [p,p])),
        RESULTS: { GRANTED: 'granted' }, check: async () => state.grants,
        requestMultiple: async (list) => { state.requests++; return state.request(list); },
      };`,
    '../profiles': `export const profileScope = () => 'student-fixture-0001'; export const profileSnapshot = () => ({ ready: true, profiles: [{id:'student-fixture-0001',name:'QA',createdAt:1}] });`,
    'hiraia-tala': `
      export const subscribeTala = () => () => {};
      export const talaNative = () => ({ playServicesOk: () => true, stop: async () => {},
        connectivityStatus: () => ({bluetoothSupported:true,bluetoothOn:true,wifiSupported:true,wifiOn:true}),
        sha256: async () => 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
        startDiscovery: async () => { state.discoveries++; },
      });`,
    './qr': `export class QrError extends Error {};
      export const parseTeacherQr = () => ({class_id:'class',public_key:'key',class_name:'QA'});
      export const sameBinding = () => true;`,
  };
  const result = await build({ entryPoints: [path.resolve(import.meta.dirname, '../src/tala/nearby.ts')], bundle: true, write: false, platform: 'node', format: 'iife', globalName: 'api', logLevel: 'silent', plugins: [{ name: 'edges', setup(b) {
    b.onResolve({filter: /.*/}, a => Object.hasOwn(stubs, a.path) ? {path:a.path, namespace:'edge'} : undefined);
    b.onLoad({filter: /.*/, namespace:'edge'}, a => ({contents:stubs[a.path],loader:'js'}));
  }}] });
  const context = vm.createContext({ state, TextEncoder, TextDecoder, Uint8Array, btoa, atob, console,
    setTimeout: (fn: any) => { state.timers.push(fn); return state.timers.length; }, clearTimeout() {},
  });
  vm.runInContext(result.outputFiles[0].text, context);
  const api = context.api as typeof import('../src/tala/nearby');
  const store: any = {
    bindings: async () => state.bindings, binding: async () => state.bindings[0],
    bind: async (scope: string, binding: any) => { state.bindings = [{scope, ...binding, last_sync:0, dropped:0}]; },
    settleLegacyClass: async () => {}, rejoinNotice: async () => 0, leaves: async () => [],
  };
  await api.initTala({store, installationId:'install', enabled:true});
  await settle();
  return { state, api };
}
const settle = () => new Promise(r => setImmediate(r));

test('automatic startup and foreground resume never prompt for denied permissions', async () => {
  const {state,api} = await harness();
  assert.equal(state.requests, 0);
  assert.equal(api.talaSnapshot().detail, 'permission');
  state.focus('background'); state.focus('active'); await settle();
  assert.equal(state.requests, 0);
  assert.equal(state.discoveries, 0);
});

test('QR denial preserves the binding and does not prompt again on permission-dialog return', async () => {
  const {state,api} = await harness(false);
  await api.enrollQr('fixture', async () => true);
  assert.equal(state.requests, 1);
  state.focus('background'); state.focus('active'); await settle();
  assert.equal(state.requests, 1);
  assert.equal(api.talaSnapshot().bound, true);
  assert.equal(api.talaSnapshot().detail, 'permission');
  assert.equal(state.bindings[0].scope, 'student-fixture-0001');
});

test('an explicit Sync retry requests again and resumes discovery after permission grant', async () => {
  const {state,api} = await harness();
  state.requests = 0;
  await api.syncNow();
  assert.equal(state.requests, 1);
  state.request = async (list: string[]) => { state.grants = true; return Object.fromEntries(list.map(p => [p,'granted'])); };
  await api.syncNow();
  assert.equal(state.requests, 2);
  assert.equal(state.discoveries, 1);
});

test('focus callbacks during one permission request do not issue another request', async () => {
  const {state,api} = await harness(false);
  let resolve: (value: any) => void = () => {};
  state.request = () => new Promise(r => { resolve = r; });
  const join = api.enrollQr('fixture', async () => true); await settle();
  state.focus('background'); state.focus('active'); await settle();
  assert.equal(state.requests, 1);
  resolve({ACCESS_FINE_LOCATION:'denied'}); await join; await settle();
  assert.equal(state.requests, 1);
  assert.equal(state.discoveries, 0);
});

test('typed code joining still asks for permissions on the explicit user action', async () => {
  const {state,api} = await harness(false);
  await api.enrollCode('RKHM-8KMB-P7NC', async () => true);
  assert.equal(state.requests, 1);
  assert.equal(api.talaSnapshot().detail, 'permission');
});

test('already granted permissions permit automatic sync without another dialog', async () => {
  const {state,api} = await harness(); state.requests = 0; state.grants = true;
  await api.startTalaSession();
  assert.equal(state.requests, 0);
  assert.equal(state.discoveries, 1);
});

test('grant completion while genuinely backgrounded does not start radio discovery', async () => {
  const {state,api} = await harness(false);
  let resolve: (value: any) => void = () => {};
  state.request = () => new Promise(r => { resolve = r; });
  const join = api.enrollQr('fixture', async () => true); await settle();
  state.focus('background'); state.grants = true;
  resolve({ACCESS_FINE_LOCATION:'granted'}); await join; await settle();
  assert.equal(state.discoveries, 0);
  state.focus('active'); await settle();
  assert.equal(state.discoveries, 1);
  assert.equal(state.requests, 1);
});
