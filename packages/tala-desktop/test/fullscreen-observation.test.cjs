'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { waitForNativeFullscreenEntry } = require('./fullscreen-trace.cjs');

const display = { x: -1440, y: 80, width: 1440, height: 900 };
const url = 'tala-offline://app/';
function fixture(states, { platform = 'darwin', windows = 1, preferences = {} } = {}) {
  let observations = 0, preferenceReads = 0, inputs = 0;
  const app = { evaluate: async (fn, target) => {
    const state = states[Math.min(observations++, states.length - 1)];
    const win = { id: 7, isDestroyed: () => false,
      isSimpleFullScreen: () => state.simple ?? false, isFullScreen: () => state.native ?? false,
      getBounds: () => state.bounds ?? display,
      setSimpleFullScreen: () => { inputs++; }, setFullScreen: () => { inputs++; },
      webContents: { getURL: () => url,
        getLastWebPreferences: () => { preferenceReads++; return preferences; },
        executeJavaScript: async code => {
          assert.equal(code, 'Boolean(document.fullscreenElement)'); return state.dom ?? true;
        } } };
    // Execute the actual function serialized for Electron, including its real
    // window selection. This is a control, not a native macOS result.
    return vm.runInNewContext('(' + fn.toString() + ')(electron, target)', {
      process: { platform }, target, electron: { BrowserWindow: { getAllWindows: () => Array(windows).fill(win) },
        screen: { getDisplayMatching: () => ({ bounds: display }) } },
    });
  } };
  return { app, counts: () => ({ observations, preferenceReads, inputs }) };
}
const fast = { timeoutMs: 50, intervalMs: 2 };

test('actual simple fullscreen passes without the omitted preference or native Space event', async () => {
  const f = fixture([{ simple: true }]);
  const r = await waitForNativeFullscreenEntry(f.app, url, fast);
  assert.equal(r.mode, 'simple-current-desktop'); assert.equal(r.htmlFullscreen, true);
  assert.deepEqual({ ...r.bounds }, display); assert.deepEqual({ ...r.display }, display);
  assert.deepEqual(f.counts(), { observations: 1, preferenceReads: 0, inputs: 0 });
});
test('waits for observed mode and full display coverage without changing the window', async () => {
  const f = fixture([{}, { simple: true, bounds: { ...display, height: 768 } }, { simple: true }]);
  assert.equal((await waitForNativeFullscreenEntry(f.app, url, fast)).mode, 'simple-current-desktop');
  assert.deepEqual(f.counts(), { observations: 3, preferenceReads: 0, inputs: 0 });
});
test('display-sized ordinary window, missing DOM fullscreen and incomplete bounds all refuse', async () => {
  for (const state of [{}, { simple: true, dom: false },
    { simple: true, bounds: { ...display, y: display.y + 20 } },
    { simple: true, bounds: { ...display, width: NaN } }]) {
    const f = fixture([state], { preferences: { disableHtmlFullscreenWindowResize: true } });
    await assert.rejects(waitForNativeFullscreenEntry(f.app, url, fast), error => {
      assert.match(error.message, /Fullscreen observation did not satisfy/);
      assert.equal(error.expected.fullDisplayCoverage, true); assert.equal(error.actual.platform, 'darwin');
      return true;
    });
    assert.equal(f.counts().inputs, 0); assert.equal(f.counts().preferenceReads, 0);
  }
});
test('teacher-owned native fullscreen requires explicit expected mode and actual DOM/display state', async () => {
  const f = fixture([{ native: true }]);
  await assert.rejects(waitForNativeFullscreenEntry(f.app, url, fast), /did not satisfy simple-current-desktop/);
  const r = await waitForNativeFullscreenEntry(f.app, url, { ...fast, expectedMode: 'existing-native-fullscreen' });
  assert.equal(r.mode, 'existing-native-fullscreen'); assert.equal(r.simpleFullscreen, false);
  assert.equal(f.counts().inputs, 0);
});
test('missing or ambiguous target window refuses, without observing a different window', async () => {
  for (const windows of [0, 2]) await assert.rejects(
    waitForNativeFullscreenEntry(fixture([{ simple: true }], { windows }).app, url, fast),
    /exactly one presentation window/);
});
test('observation deadline also bounds a stalled Electron evaluation', async () => {
  await assert.rejects(waitForNativeFullscreenEntry({ evaluate: () => new Promise(() => {}) }, url, fast),
    /Timed out: fullscreen state observation/);
});
test('non-macOS keeps its existing DOM/native platform checks', async () => {
  for (const platform of ['linux', 'win32']) {
    const f = fixture([{}], { platform, windows: 0 });
    assert.deepEqual({ ...await waitForNativeFullscreenEntry(f.app, url, fast) }, { platform });
    assert.equal(f.counts().inputs, 0);
  }
});
