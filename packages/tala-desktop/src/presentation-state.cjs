'use strict';
// Read-only state for choosing the existing dialog before a fullscreen request.
// A denied Electron fullscreen request remains pending and can strand later
// requests in the same document. No renderer operation changes window state.
const CHANNEL = 'tala-presentation:state';
function createPresentationState({ ipcMain, windows, trusted, platform = process.platform }) {
  const states = new WeakMap();
  ipcMain.handle(CHANNEL, (event, ...args) => {
    const state = states.get(event.sender);
    if (args.length || !state || !windows.has(state.win) || state.win.isDestroyed() ||
        !event.senderFrame || event.senderFrame !== event.sender.mainFrame ||
        !trusted(event.senderFrame.url) || event.senderFrame.url !== event.sender.getURL()) return null;
    return state.observe();
  });
  return {
    attach(win) {
      const wc = win.webContents;
      let html = false, htmlOwnsNative = false, teacherNative = false;
      let revision = 0, preferDialog = platform === 'darwin' && win.isFullScreen() && !win.isSimpleFullScreen();
      teacherNative = preferDialog;
      const observe = () => {
        const native = !win.isDestroyed() && win.isFullScreen();
        if (!native && !html) htmlOwnsNative = false;
        // A native Space can still be leaving after isFullScreen turns false.
        // Once observed, retain its dialog choice until the completed leave
        // event; a resize/focus observation must not unlock HTML entry early.
        if (platform !== 'darwin' || win.isSimpleFullScreen()) teacherNative = false;
        else if (native && !htmlOwnsNative) teacherNative = true;
        if (preferDialog !== teacherNative) { preferDialog = teacherNative; revision++; }
        return { revision, preferDialog };
      };
      const publish = () => {
        if (win.isDestroyed()) return;
        const state = observe();
        if (trusted(wc.getURL())) wc.send(CHANNEL, state);
      };
      // HTML entry can make isFullScreen true itself. Retain ownership through
      // its trailing native leave event; it is not the teacher's native mode.
      win.on('enter-html-full-screen', () => { if (!teacherNative) htmlOwnsNative = true; html = true; publish(); });
      win.on('leave-html-full-screen', () => { html = false; publish(); });
      for (const event of ['enter-full-screen', 'resize', 'focus']) win.on(event, publish);
      win.on('leave-full-screen', () => { teacherNative = false; publish(); });
      wc.on('did-navigate', () => { html = false; publish(); });
      wc.on('render-process-gone', () => { html = false; publish(); });
      win.once('closed', () => states.delete(wc));
      states.set(wc, { win, observe });
      publish();
    },
  };
}
module.exports = { createPresentationState, CHANNEL };
