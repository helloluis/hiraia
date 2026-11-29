'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { presentationPreferences, attachPresentationWindow } = require('../src/presentation-window.cjs');
function window({ native = false, simple = false, url = 'tala-offline://app/' } = {}) {
  const win = new EventEmitter();
  win.webContents = new EventEmitter(); win.webContents.getURL = () => url;
  win.isDestroyed = () => false; win.isFullScreen = () => native;
  win.isSimpleFullScreen = () => simple;
  win.calls = []; win.setSimpleFullScreen = value => { win.calls.push(value); simple = value; };
  win.setFullScreen = () => assert.fail('No asynchronous native Space transition');
  return win;
}
const trusted = url => ['tala-offline://app/', 'https://tala.hiraia.org/week'].includes(url);
test('macOS HTML presentation fills the screen and rapid exit/reopen restores it without native queues', () => {
  assert.deepEqual(presentationPreferences('darwin'), { disableHtmlFullscreenWindowResize: true });
  const win = window(); attachPresentationWindow(win, { platform: 'darwin', trusted });
  for (let n = 0; n < 3; n++) {
    win.emit('enter-html-full-screen'); assert.equal(win.isSimpleFullScreen(), true);
    win.emit('enter-html-full-screen'); // duplicate event cannot take a second lease
    win.emit('leave-html-full-screen'); assert.equal(win.isSimpleFullScreen(), false);
  }
  assert.deepEqual(win.calls, [true, false, true, false, true, false]);
});
test('teacher-owned native or simple fullscreen survives the HTML presentation exit', () => {
  for (const option of [{ native: true }, { simple: true }]) {
    const win = window(option); attachPresentationWindow(win, { platform: 'darwin', trusted });
    win.emit('enter-html-full-screen'); win.emit('leave-html-full-screen');
    assert.deepEqual(win.calls, []);
  }
});
test('untrusted navigation cannot acquire presentation fullscreen; owned mode ends on navigation/crash', () => {
  const denied = window({ url: 'https://example.com/' }); attachPresentationWindow(denied, { platform: 'darwin', trusted });
  denied.emit('enter-html-full-screen'); assert.deepEqual(denied.calls, []);
  for (const event of ['did-navigate', 'render-process-gone']) {
    const win = window(); attachPresentationWindow(win, { platform: 'darwin', trusted });
    win.emit('enter-html-full-screen'); win.webContents.emit(event);
    win.emit('leave-html-full-screen'); assert.deepEqual(win.calls, [true, false]);
  }
});
test('Windows/Linux settings and event handling remain the native defaults', () => {
  for (const platform of ['win32', 'linux']) {
    assert.deepEqual(presentationPreferences(platform), {});
    const win = window(); attachPresentationWindow(win, { platform, trusted });
    win.emit('enter-html-full-screen'); win.emit('leave-html-full-screen'); assert.deepEqual(win.calls, []);
  }
});
