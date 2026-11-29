// Observations only: call the real DOM methods and retain their exact result.
// No timers, synthetic input, native state changes or fullscreen simulation.
function traceRendererFullscreen() {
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
  await application.evaluate(({ app, BrowserWindow }) => {
    const rows = globalThis.__talaNativeFullscreenTrace = [];
    const attach = win => {
      const record = event => {
        rows.push({ at: Date.now(), event, window: win.id,
          fullscreen: win.isDestroyed() ? null : win.isFullScreen(),
          simpleFullscreen: win.isDestroyed() || process.platform !== 'darwin' ? null : win.isSimpleFullScreen(),
          bounds: win.isDestroyed() ? null : win.getBounds() });
        if (rows.length > 200) rows.shift();
      };
      for (const event of ['enter-full-screen', 'leave-full-screen', 'enter-html-full-screen', 'leave-html-full-screen']) win.on(event, () => record(event));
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
async function waitForNativeFullscreenEntry(application, url) {
  return application.evaluate(({ BrowserWindow, screen }, url) => {
    if (process.platform !== 'darwin') return { platform: process.platform };
    const win = BrowserWindow.getAllWindows().find(w => w.webContents.getURL() === url);
    if (!win) throw new Error('Missing presentation window');
    if (win.webContents.getLastWebPreferences().disableHtmlFullscreenWindowResize) {
      const simple = win.isSimpleFullScreen(), native = win.isFullScreen();
      if (!simple && !native) throw new Error('HTML presentation did not enter actual screen-sized mode');
      const bounds = win.getBounds(), display = screen.getDisplayMatching(bounds).bounds;
      if (['x', 'y', 'width', 'height'].some(key => Math.abs(bounds[key] - display[key]) > 1)) throw new Error('Presentation does not cover the actual display');
      return { mode: simple ? 'simple-current-desktop' : 'existing-native-fullscreen', bounds, display };
    }
    const last = (globalThis.__talaNativeFullscreenTrace || []).filter(row => row.window === win.id &&
      ['enter-full-screen', 'leave-full-screen'].includes(row.event)).at(-1);
    if (last?.event === 'enter-full-screen') return { event: last.event, at: last.at };
    return new Promise((resolve, reject) => {
      const entered = () => { clearTimeout(timer); resolve({ event: 'enter-full-screen', at: Date.now() }); };
      const timer = setTimeout(() => { win.removeListener('enter-full-screen', entered); reject(new Error('Native fullscreen entry did not finish')); }, 8000);
      win.once('enter-full-screen', entered);
    });
  }, url);
}
module.exports = { traceRendererFullscreen, installFullscreenTrace, collectFullscreenTrace, waitForNativeFullscreenEntry };
