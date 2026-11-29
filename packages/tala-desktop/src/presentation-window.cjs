'use strict';
// HTML fullscreen on macOS must not enqueue native Space transitions. Electron
// can strand its DOM exit promise when those transitions overlap. Keep actual
// screen-sized presentation, using its synchronous current-desktop mode instead.
// No renderer bridge or new permission: trusted HTML fullscreen events only.
function presentationPreferences(platform = process.platform) {
  return platform === 'darwin' ? { disableHtmlFullscreenWindowResize: true } : {};
}

// Electron can strand HTML entry inside an existing native macOS Space. Refuse
// only that redundant entry as a defensive boundary. Presenter must avoid the
// request using its cached window state: Electron leaves a denial pending.
// This never grants permission or changes window mode.
function denyRedundantHtmlFullscreen(win, { trusted, platform = process.platform }) {
  return platform === 'darwin' && !!win && !win.isDestroyed() &&
    trusted(win.webContents.getURL()) && win.isFullScreen() && !win.isSimpleFullScreen();
}

function attachPresentationWindow(win, { trusted, platform = process.platform }) {
  if (platform !== 'darwin') return;
  let owned = false;
  const release = () => {
    if (!owned) return;
    owned = false;
    if (!win.isDestroyed() && win.isSimpleFullScreen()) win.setSimpleFullScreen(false);
  };
  win.on('enter-html-full-screen', () => {
    if (win.isDestroyed() || !trusted(win.webContents.getURL())) return;
    // A teacher's pre-existing native/simple fullscreen is not ours to undo.
    if (owned || win.isFullScreen() || win.isSimpleFullScreen()) return;
    win.setSimpleFullScreen(true);
    owned = win.isSimpleFullScreen();
  });
  win.on('leave-html-full-screen', release);
  win.webContents.on('did-navigate', release);
  win.webContents.on('render-process-gone', release);
  win.once('closed', () => { owned = false; });
}

module.exports = { presentationPreferences, attachPresentationWindow, denyRedundantHtmlFullscreen };
