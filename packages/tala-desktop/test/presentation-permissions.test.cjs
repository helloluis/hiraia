'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const policy = require('../src/policy.cjs');
const { localUrl } = require('../src/offline/runtime.cjs');
const { denyRedundantHtmlFullscreen } = require('../src/presentation-window.cjs');
const source = fs.readFileSync(path.join(__dirname, '../src/main.cjs'), 'utf8');
// Run the actual session registration functions, with only Electron boundaries
// replaced. No app startup, window, network or native fullscreen is simulated as
// acceptance; these controls establish the permission decision's narrow scope.
const registration = source.slice(source.indexOf('function fullscreenDenied('), source.indexOf('function menu()'));
function fixture({ platform = 'darwin', url = policy.ORIGIN + '/week', native = true, simple = false } = {}) {
  const state = { native, simple, mutations: 0 };
  const wc = { getURL: () => url };
  const win = { webContents: wc, isDestroyed: () => false,
    isFullScreen: () => state.native, isSimpleFullScreen: () => state.simple,
    setFullScreen: () => state.mutations++, setSimpleFullScreen: () => state.mutations++ };
  let check, request;
  const ses = { webRequest: { onHeadersReceived() {} }, setPermissionCheckHandler(fn) { check = fn; },
    setPermissionRequestHandler(fn) { request = fn; }, setDevicePermissionHandler() {}, on() {} };
  vm.runInNewContext(registration + '\nconfigureSession(ses);', { ses, policy, localUrl, origin: policy.ORIGIN,
    BrowserWindow: { fromWebContents: value => value === wc ? win : null },
    denyRedundantHtmlFullscreen: (window, options) => denyRedundantHtmlFullscreen(window, { ...options, platform }) });
  function decision(permission, requestingUrl = url, sender = wc) {
    let callback;
    request(sender, permission, value => { callback = value; }, { requestingUrl });
    const checked = check(sender, permission, requestingUrl);
    assert.equal(callback, checked, 'request and check handlers must agree');
    assert.equal(state.mutations, 0, 'permission decisions never change a teacher window');
    return checked;
  }
  return { decision, state };
}
test('both handlers deny redundant fullscreen only in a trusted native Mac Space', () => {
  for (const url of [policy.ORIGIN + '/week', 'tala-offline://app/']) {
    const f = fixture({ url });
    assert.equal(f.decision('fullscreen'), false);
    assert.equal(f.decision('clipboard-sanitized-write'), true);
  }
});
test('normal and simple Mac windows retain the existing fullscreen permission', () => {
  for (const state of [{ native: false, simple: false }, { native: false, simple: true }, { native: true, simple: true }]) {
    assert.equal(fixture(state).decision('fullscreen'), true);
  }
});
test('non-Mac permissions are unchanged even when a window is native fullscreen', () => {
  for (const platform of ['win32', 'linux']) for (const url of [policy.ORIGIN, 'tala-offline://app/']) {
    assert.equal(fixture({ platform, url }).decision('fullscreen'), true);
  }
});
test('untrusted top-level origins remain denied in every window mode', () => {
  for (const url of ['https://example.com', 'https://tala.hiraia.org.evil.test/', 'tala-offline://other/', 'file:///tmp/a', 'about:blank']) {
    for (const native of [true, false]) {
      const f = fixture({ url, native });
      for (const permission of ['fullscreen', 'clipboard-sanitized-write', 'media']) assert.equal(f.decision(permission), false);
    }
  }
});
test('request origins must still match their trusted online or local context', () => {
  for (const [url, request] of [[policy.ORIGIN, 'https://evil.test/'], [policy.ORIGIN, 'tala-offline://app/'],
    ['tala-offline://app/', policy.ORIGIN], ['tala-offline://app/', 'tala-offline://other/']]) {
    const f = fixture({ url, native: false });
    for (const permission of ['fullscreen', 'clipboard-sanitized-write']) assert.equal(f.decision(permission, request), false);
  }
});
test('all other permissions and absent senders preserve their prior denial', () => {
  for (const platform of ['darwin', 'win32', 'linux']) for (const native of [true, false]) {
    const f = fixture({ platform, native });
    for (const permission of ['media', 'notifications', 'geolocation', 'midi', 'clipboard-read', 'unknown']) assert.equal(f.decision(permission), false);
    assert.equal(f.decision('fullscreen', policy.ORIGIN, null), false);
  }
});
test('native-to-normal transition is read afresh, without a sticky grant or mode mutation', () => {
  const f = fixture();
  assert.equal(f.decision('fullscreen'), false);
  f.state.native = false; // Teacher leaves native fullscreen while dialog remains open.
  assert.equal(f.decision('fullscreen'), true);
  f.state.native = true;
  assert.equal(f.decision('fullscreen'), false);
  assert.equal(f.state.mutations, 0);
});
