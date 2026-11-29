// Observations only: call the real DOM methods and retain their exact result.
// No timers, synthetic input, native state changes or fullscreen simulation.
function traceRendererFullscreen() {
  if (Array.isArray(window.__talaFullscreenTrace)) return;
  const rows = window.__talaFullscreenTrace = [];
  const pending = window.__talaFullscreenPending = {};
  let sequence = 0;
  const record = (event, error, detail = {}) => {
    rows.push({ at: Date.now(), event, fullscreen: document.fullscreenElement?.tagName ?? null,
      dialogs: [...document.querySelectorAll('dialog')].map(d => ({ open: d.open, modal: d.matches(':modal') })),
      ...detail, ...(error ? { error: error.name || 'Error' } : {}) });
    if (rows.length > 200) rows.shift();
  };
  for (const [prototype, method] of [[Element.prototype, 'requestFullscreen'], [Document.prototype, 'exitFullscreen'], [HTMLDialogElement.prototype, 'close'], [HTMLDialogElement.prototype, 'showModal']]) {
    const original = prototype[method];
    if (typeof original !== 'function') continue;
    prototype[method] = function (...args) {
      const id = ++sequence, at = Date.now();
      record(method + ':call', null, { id });
      let result;
      try { result = Reflect.apply(original, this, args); }
      catch (error) { record(method + ':throw', error, { id }); throw error; }
      if (result && typeof result.then === 'function') {
        pending[id] = { method, at };
        const settled = (event, error) => { delete pending[id]; record(event, error, { id, latencyMs: Date.now() - at }); };
        result.then(() => settled(method + ':resolved'), error => settled(method + ':rejected', error));
      } else record(method + ':returned', null, { id });
      return result;
    };
  }
  document.addEventListener('fullscreenchange', () => record('fullscreenchange'));
  document.addEventListener('keydown', event => { if (event.key === 'Escape') record('Escape'); }, true);
  document.addEventListener('cancel', () => record('dialog:cancel'), true);
}

async function installFullscreenTrace(application) {
  await application.context().addInitScript(traceRendererFullscreen);
  await application.evaluate(({ app, BrowserWindow, screen }) => {
    const rows = globalThis.__talaNativeFullscreenTrace = [];
    const attach = win => {
      const record = event => {
        rows.push({ at: Date.now(), event, window: win.id,
          fullscreen: win.isDestroyed() ? null : win.isFullScreen(),
          simpleFullscreen: win.isDestroyed() || process.platform !== 'darwin' ? null : win.isSimpleFullScreen(),
          bounds: win.isDestroyed() ? null : win.getBounds(),
          display: win.isDestroyed() ? null : screen.getDisplayMatching(win.getBounds()).bounds });
        if (rows.length > 200) rows.shift();
      };
      for (const event of ['enter-full-screen', 'leave-full-screen', 'enter-html-full-screen', 'leave-html-full-screen']) win.on(event, () => record(event));
      record('trace-attached');
    };
    app.on('browser-window-created', (_event, win) => attach(win));
    BrowserWindow.getAllWindows().forEach(attach);
  });
}

async function collectFullscreenTrace(application, bounded) {
  const native = await bounded(application.evaluate(() => globalThis.__talaNativeFullscreenTrace || []), 2000, 'native fullscreen evidence').catch(() => null);
  const renderers = [];
  for (const [index, page] of application.windows().entries()) if (!page.isClosed()) {
    const evidence = await bounded(page.evaluate(() => ({ events: window.__talaFullscreenTrace || [],
      unsettled: Object.entries(window.__talaFullscreenPending || {}).map(([id, request]) => ({ id, ...request, elapsedMs: Date.now() - request.at })) })),
      2000, 'renderer fullscreen evidence').catch(() => null);
    renderers.push({ index, ...evidence });
  }
  return { native, renderers };
}
async function observeFullscreenWindow({ BrowserWindow, screen }, url) {
  if (process.platform !== 'darwin') return { platform: process.platform };
  const matches = BrowserWindow.getAllWindows().filter(w => !w.isDestroyed() && w.webContents.getURL() === url);
  if (matches.length !== 1) throw new Error('Expected exactly one presentation window');
  const win = matches[0], bounds = win.getBounds();
  return { platform: process.platform, window: win.id, at: Date.now(),
    simpleFullscreen: win.isSimpleFullScreen(), nativeFullscreen: win.isFullScreen(),
    bounds, display: screen.getDisplayMatching(bounds).bounds,
    htmlFullscreen: await win.webContents.executeJavaScript('Boolean(document.fullscreenElement)') };
}

async function waitForNativeFullscreenEntry(application, url, {
  expectedMode = 'simple-current-desktop', timeoutMs = 8000, intervalMs = 100,
} = {}) {
  const { bounded } = require('./harness.cjs');
  if (!['simple-current-desktop', 'existing-native-fullscreen'].includes(expectedMode) ||
      !Number.isFinite(timeoutMs) || timeoutMs <= 0 || !Number.isFinite(intervalMs) || intervalMs <= 0) {
    throw new Error('Invalid fullscreen observation options');
  }
  const started = performance.now(), deadline = started + timeoutMs;
  let last;
  do {
    last = await bounded(application.evaluate(observeFullscreenWindow, url),
      Math.max(1, Math.min(2000, deadline - performance.now())), 'fullscreen state observation');
    if (last.platform !== 'darwin') return last;
    // The reviewed darwin policy is simple fullscreen unless this test explicitly
    // entered teacher-owned native fullscreen first. Preferences are not state:
    // getLastWebPreferences() need not return disableHtmlFullscreenWindowResize.
    const mode = last.simpleFullscreen && !last.nativeFullscreen ? 'simple-current-desktop' :
      last.nativeFullscreen && !last.simpleFullscreen ? 'existing-native-fullscreen' : null;
    const covers = ['x', 'y', 'width', 'height'].every(key => Number.isFinite(last.bounds?.[key]) &&
      Number.isFinite(last.display?.[key]) && Math.abs(last.bounds[key] - last.display[key]) <= 1) &&
      last.bounds.width > 0 && last.bounds.height > 0;
    if (mode === expectedMode && covers && last.htmlFullscreen === true) {
      return { ...last, mode, elapsedMs: performance.now() - started };
    }
    const remaining = deadline - performance.now();
    if (remaining <= 0) break;
    await new Promise(resolve => setTimeout(resolve, Math.min(intervalMs, remaining)));
  } while (performance.now() < deadline);
  const error = new Error('Fullscreen observation did not satisfy ' + expectedMode + ': ' + JSON.stringify(last));
  error.actual = last; error.expected = { mode: expectedMode, htmlFullscreen: true, fullDisplayCoverage: true };
  throw error;
}
module.exports = { traceRendererFullscreen, installFullscreenTrace, collectFullscreenTrace, waitForNativeFullscreenEntry, observeFullscreenWindow };
