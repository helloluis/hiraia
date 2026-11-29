'use strict';
const assert = require('node:assert/strict');
const { eventually } = require('./async-state.cjs');
const { observeFullscreenWindow, waitForNativeFullscreenEntry } = require('./fullscreen-trace.cjs');

async function teacherMode(application, page, enabled) {
  const transition = await application.evaluate(({ BrowserWindow }, { url, enabled }) => {
    const matches = BrowserWindow.getAllWindows().filter(w => !w.isDestroyed() && w.webContents.getURL() === url);
    if (matches.length !== 1) throw new Error('Expected one teacher window');
    const win = matches[0], changed = win.isFullScreen() !== enabled;
    const since = (globalThis.__talaNativeFullscreenTrace || []).length;
    win.setFullScreen(enabled); // Explicit test/operator action, not product policy.
    return { changed, since, window: win.id };
  }, { url: page.url(), enabled });
  if (transition.changed) await eventually(() => application.evaluate((_electron, { transition, enabled }) =>
    (globalThis.__talaNativeFullscreenTrace || []).slice(transition.since).some(row => row.window === transition.window &&
      row.event === (enabled ? 'enter-full-screen' : 'leave-full-screen')), { transition, enabled }),
  value => value === true, 'teacher native transition completed', { timeout: 10000 });
  return await eventually(() => application.evaluate(observeFullscreenWindow, page.url()), state => {
    if (state.platform !== 'darwin' || state.nativeFullscreen !== enabled || state.simpleFullscreen !== false) return false;
    return !enabled || ['x', 'y', 'width', 'height'].every(k => Number.isFinite(state.bounds[k]) &&
      Math.abs(state.bounds[k] - state.display[k]) <= 1);
  }, 'teacher-owned native window state', { timeout: 10000 });
}

// Real Presenter from the local app, real input and Electron's permission path.
// This is explicitly a dialog fallback, never evidence of DOM fullscreen.
async function checkTeacherNativePresenter(application, page, start, onProgress = () => {}) {
  const result = { mode: 'dialog fallback inside teacher-owned native fullscreen', cycles: [] };
  const phase = value => { result.phase = value; onProgress(result); };
  phase('teacher enters native fullscreen');
  result.before = await teacherMode(application, page, true);
  assert.equal(result.before.htmlFullscreen, false);
  async function beginFallback() {
    phase('real activation and rejected HTML entry, cycle ' + (result.cycles.length + 1));
    const since = await page.evaluate(() => window.__talaFullscreenTrace.length);
    await start.click();
    await page.locator('dialog:modal').waitFor();
    await page.waitForFunction(since => window.__talaFullscreenTrace.slice(since).some(e => e.event === 'requestFullscreen:rejected'), since);
    assert.equal(await page.evaluate(() => !!document.fullscreenElement), false);
    const before = await page.locator('dialog[open]').innerText();
    phase('real Presenter navigation');
    await page.keyboard.press('ArrowRight');
    await eventually(() => page.locator('dialog[open]').innerText(), text => text !== before, 'real Presenter navigation');
    const observed = await application.evaluate(observeFullscreenWindow, page.url());
    assert.equal(observed.nativeFullscreen, true); assert.equal(observed.simpleFullscreen, false);
    result.cycles.push({ observed, navigationChanged: true, htmlEntry: 'rejected',
      trace: await page.evaluate(since => window.__talaFullscreenTrace.slice(since), since) });
  }
  async function closeAndInspect() {
    phase('Escape and restored control hit-test');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.fullscreenElement && !document.querySelector('dialog[open]'));
    // Real click in the next cycle must still reach this control. Also retain an
    // actual hit-test to distinguish hidden/covered controls without forcing.
    await start.scrollIntoViewIfNeeded();
    assert.equal(await start.evaluate(button => {
      const b = button.getBoundingClientRect(), hit = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
      return hit === button || button.contains(hit);
    }), true, 'teacher presenter control tappable after exit');
  }
  await beginFallback(); await closeAndInspect();
  result.afterExit = await application.evaluate(observeFullscreenWindow, page.url());
  assert.equal(result.afterExit.nativeFullscreen, true); assert.equal(result.afterExit.simpleFullscreen, false);
  await beginFallback(); // Actual unforced click proves controls restored.
  phase('teacher leaves native fullscreen while dialog remains open');
  result.teacherLeavesWhileOpen = await teacherMode(application, page, false);
  assert.equal(await page.locator('dialog:modal').count(), 1, 'teacher mode change keeps presentation visible');
  await page.keyboard.press('Home');
  await closeAndInspect();
  // Next activation in a normal window must again enter genuine HTML + simple
  // fullscreen. A sticky denial or cached permission is a failure.
  await start.click(); await page.locator('dialog:modal').waitFor();
  phase('next normal activation enters actual DOM and simple fullscreen');
  result.nextNormalEntry = await waitForNativeFullscreenEntry(application, page.url());
  await closeAndInspect();
  result.final = await application.evaluate(observeFullscreenWindow, page.url());
  assert.equal(result.final.nativeFullscreen, false); assert.equal(result.final.simpleFullscreen, false);
  phase('completed');
  return result;
}
module.exports = { teacherMode, checkTeacherNativePresenter };
