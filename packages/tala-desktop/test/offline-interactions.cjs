// Actual React components in Chromium. IPC and fullscreen timing are simulated;
// this is a deterministic regression check, not native storage/OS evidence.
const path = require('node:path'), fs = require('node:fs'), os = require('node:os'), http = require('node:http');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { chromium } = require('playwright');
const { eventually } = require('./async-state.cjs');
const { traceRendererFullscreen } = require('./fullscreen-trace.cjs');
const { checkTeacherNativePresenter } = require('./teacher-native-presentation.cjs');
const root = path.resolve(__dirname, '../../..'), web = path.join(root, 'packages/tala-web');
const dependencyWeb = require('../scripts/checkin.cjs').fixturePaths().web;
const webRequire = createRequire(path.join(dependencyWeb, 'package.json'));
// Resolve the build tool through the already-declared, locked tsx toolchain.
const esbuild = createRequire(webRequire.resolve('tsx/package.json'))('esbuild');
const output = process.argv[2];
if (!output) throw new Error('Provide an external evidence JSON output path');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'tala-interactions-'));
const proposal = process.env.TALA_PRESENTER_PROPOSAL;
const report = { kind: 'actual React components in Chromium; simulated IPC and fullscreen timing', results: [], pageErrors: [],
  ...(proposal ? { proposalOnly: true, presenterSha256: require('node:crypto').createHash('sha256').update(fs.readFileSync(proposal)).digest('hex') } : {}) };
let browser, server;
async function check(name, fn) {
  const evidence = await fn();
  report.results.push({ name, status: 'passed', ...evidence });
  console.log('PASS', name);
}
(async () => {
  fs.writeFileSync(path.join(temp, 'session.ts'), 'export const useSession=()=>({user:null});');
  const code = `import {createRoot} from 'react-dom/client';import {useRef} from 'react';
    import {LangProvider} from ${JSON.stringify(path.join(web, 'src/i18n'))};
    import {PackLocalMaterials} from ${JSON.stringify(path.join(web, 'src/features/offline/PackLocalMaterials'))};
    import {Presenter} from ${JSON.stringify(path.join(web, 'src/features/slides/Presenter'))};
    const layouts=location.search==='?fallback'?[0,1].map(index=>({id:'synthetic-'+index,index,day:1,kind:'concept',master:'light',background:'FFFFFF',
      footer:{text:'Synthetic slide '+(index+1),color:'000000'},numberColor:'000000',label:'Synthetic',section:'Fixture',items:[],notes:'',crowded:false,picture:null})):[];
    function UI(){const ref=useRef(null);window.__restartPresenter=()=>ref.current.start(0);if(location.search==='?pack')return <PackLocalMaterials detail={{content:{packId:'math26-g5-t2-w10'},language:'en'} as any}/>;
      return <><button onClick={()=>ref.current.start(0)}>Start fixture presenter</button><button onClick={()=>window.__afterClicks++}>After presenter</button>
        <Presenter ref={ref} onExit={()=>window.__exitNotifications++} view={{layouts,title:'Synthetic transition fixture',kind:'pack'} as any}/></>;}
    createRoot(document.getElementById('app')).render(<LangProvider initial="en"><UI/></LangProvider>);`;
  const core = require(path.join(root, 'packages/tala-core/package.json')).exports;
  await esbuild.build({ stdin: { contents: code, resolveDir: web, sourcefile: 'interaction.tsx', loader: 'tsx' },
    outfile: path.join(temp, 'app.js'), bundle: true, platform: 'browser', format: 'iife', target: 'chrome134', jsx: 'automatic', minify: true,
    tsconfig: path.join(web, 'tsconfig.json'), define: { 'process.env.NODE_ENV': '"production"' },
    nodePaths: [path.join(dependencyWeb, 'node_modules'), path.resolve(dependencyWeb, '../../node_modules')],
    alias: { '@/data/session': path.join(temp, 'session.ts'), ...Object.fromEntries(Object.entries(core).map(([key, value]) =>
      ['@hiraia/tala-core' + (key === '.' ? '' : key.slice(1)), path.resolve(root, 'packages/tala-core', value)])) },
    plugins: [{ name: 'reviewed-presenter-proposal', setup(build) {
      if (proposal) build.onLoad({ filter: /\/slides\/Presenter\.tsx$/ }, args => ({ contents: fs.readFileSync(proposal, 'utf8'), loader: 'tsx', resolveDir: path.dirname(args.path) }));
    } }, { name: 'unused-next', setup(build) { build.onResolve({ filter: /^next\/(link|navigation)$/ }, args => ({ path: webRequire.resolve(args.path), sideEffects: false })); } }] });
  // Actual Presenter utility classes, including its naturally timed opacity and
  // pointer-events states. No test changes the control's class/style or timers.
  const tailwindConfig=webRequire('tailwindcss/loadConfig')(path.join(web,'tailwind.config.ts'));
  tailwindConfig.content=[path.join(web,'src/features/slides/Presenter.tsx')];
  const presenterCss=(await webRequire('postcss')([webRequire('tailwindcss')(tailwindConfig)])
    .process('@tailwind utilities;',{from:undefined})).css;
  server = http.createServer((req, res) => {
    if (req.url === '/app.js') { res.writeHead(200, { 'Content-Type': 'application/javascript' }); res.end(fs.readFileSync(path.join(temp, 'app.js'))); }
    else if(req.url==='/presenter.css'){res.writeHead(200,{'Content-Type':'text/css'});res.end(presenterCss);}
    else { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<!doctype html><html><head><link rel="stylesheet" href="/presenter.css"></head><body><div id="app"></div><script src="/app.js"></script></body></html>'); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true, chromiumSandbox: true, args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--disable-background-networking'] });
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  page.on('pageerror', error => report.pageErrors.push(error.message));
  await page.addInitScript(() => {
    window.__reads = 0; window.__opens = []; window.__afterClicks = 0; window.__savedState = 'saved';
    window.talaOffline = { subscribe: fn => { window.__notify = fn; return () => {}; }, invoke: async (action, input) => {
      if (action === 'progress') return null;
      if (action === 'identity') return { account: true };
      if (action === 'inspect') { const first = ++window.__reads <= 3; return { state: first ? 'online-only' : window.__savedState, saved: first || window.__savedState === 'online-only' ? null : { id: input.id } }; }
      throw new Error('Unexpected action ' + action);
    }, openLibrary: async id => { window.__opens.push(id); } };
  });
  const states = () => page.locator('[data-pack-local-materials] h2').locator('..').locator('[data-local-state]').evaluateAll(nodes => nodes.map(node => node.dataset.localState));
  await check('already-saved activation refreshes all three stale badges without a transfer', async () => {
    await page.goto(origin + '/?pack');
    await page.waitForFunction(() => window.__opens.length === 1);
    const actual = await eventually(states, values => values.length === 3 && values.every(v => v === 'saved'), 'saved material badges', { timeout: 3000 });
    assert.deepEqual(actual, ['saved', 'saved', 'saved']);
    return { states: actual, inspections: await page.evaluate(() => window.__reads) };
  });
  await check('badge refresh reflects a changed or locked account, not a forced saved label', async () => {
    await page.evaluate(() => { window.__savedState = 'update-available'; window.__notify(null); });
    await eventually(states, values => values.length === 3 && values.every(v => v === 'update-available'), 'update state');
    await page.evaluate(() => { window.__savedState = 'online-only'; window.__notify(null); });
    const actual = await eventually(states, values => values.length === 3 && values.every(v => v === 'online-only'), 'locked state');
    assert.deepEqual(actual, ['online-only', 'online-only', 'online-only']);
    return { states: actual };
  });
  async function presenter(options = {}) {
    await page.goto(origin + '/?present');
    await page.evaluate(options => {
      let full = null; window.__exitCalls = 0; window.__entries = []; window.__exitNotifications = 0;
      Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => full });
      window.__observedExit = () => { full = null; document.dispatchEvent(new Event('fullscreenchange')); };
      document.exitFullscreen = async () => {
        window.__exitCalls++;
        if (options.rejectOnce && window.__exitCalls === 1) throw new DOMException('Synthetic exit refusal', 'NotAllowedError');
        if (options.neverExitOnce && window.__exitCalls === 1) await new Promise(() => {});
        if (options.deferExit) await new Promise(resolve => { window.__completeExit = resolve; });
        full = null; document.dispatchEvent(new Event('fullscreenchange'));
      };
      HTMLElement.prototype.requestFullscreen = function () { return new Promise(resolve => {
        window.__entries.push(() => { full = this; document.dispatchEvent(new Event('fullscreenchange')); if (!options.neverEntryPromise) resolve(); });
      }); };
    }, options);
  }
  const start = async () => { await page.getByRole('button', { name: 'Start fixture presenter', exact: true }).click(); await page.locator('dialog[open]').waitFor(); };
  const complete = index => page.evaluate(index => window.__entries[index](), index);
  const escape = async (wait = true) => { await page.keyboard.press('Escape'); if (wait) await page.locator('dialog[open]').waitFor({ state: 'hidden' }); };
  const state = () => page.evaluate(() => ({ fullscreen: !!document.fullscreenElement, modal: !!document.querySelector('dialog:modal'), exitCalls: window.__exitCalls }));
  async function stopped(exits) {
    const actual = await eventually(state, s => !s.fullscreen && !s.modal && s.exitCalls === exits, 'presenter exited');
    await page.getByRole('button', { name: 'After presenter', exact: true }).click();
    return actual;
  }
  await check('normal fullscreen entry and Escape restore clickable controls', async () => {
    await presenter(); await start(); await complete(0); await escape(); return stopped(1);
  });
  await check('Escape before entry completes exits late fullscreen exactly once', async () => {
    await presenter(); await start(); await escape(false); await complete(0); return stopped(1);
  });
  await check('presentation can be reopened after a late exit', async () => {
    await start(); await complete(1); await escape(); return stopped(2);
  });
  await check('a late old entry does not close an active new presentation', async () => {
    await presenter(); await start(); await escape(false);
    // Simulated imperative re-entry checks ownership even while the old native
    // transition is pending; the normal UI cannot click through a modal.
    await page.evaluate(() => window.__restartPresenter()); await complete(0);
    const active = await state(); assert.deepEqual(active, { fullscreen: true, modal: true, exitCalls: 0 });
    await complete(1); await escape(); return { active, stopped: await stopped(1) };
  });
  await check('pending fullscreen exit retains the visible dialog until completion', async () => {
    await presenter({ deferExit: true }); await start(); await complete(0);
    await page.keyboard.press('Escape');
    const pending = await page.evaluate(() => ({
      fullscreen: !!document.fullscreenElement, modal: !!document.querySelector('dialog:modal'),
      open: !!document.querySelector('dialog[open]'), content: document.querySelector('dialog > div')?.childElementCount > 0,
      exits: window.__exitCalls, notifications: window.__exitNotifications,
    }));
    assert.equal(pending.fullscreen, true); assert.equal(pending.modal, true); assert.equal(pending.open, true);
    assert.equal(pending.content, true);
    assert.equal(pending.exits, 1); assert.equal(pending.notifications, 0);
    await page.keyboard.press('Escape'); assert.equal(await page.evaluate(() => window.__exitCalls), 1);
    await page.evaluate(() => window.__completeExit());
    const after = await stopped(1); assert.equal(await page.evaluate(() => window.__exitNotifications), 1);
    return { pending, after };
  });
  await check('rejected fullscreen exit leaves a usable presentation and allows an explicit retry', async () => {
    await presenter({ rejectOnce: true }); await start(); await complete(0);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__exitCalls === 1);
    assert.deepEqual(await state(), { fullscreen: true, modal: true, exitCalls: 1 });
    assert.equal(await page.evaluate(() => window.__exitNotifications), 0);
    await escape(); return stopped(2);
  });
  await check('rapid Escape retains the stage through both pending entry and pending exit', async () => {
    await presenter({ deferExit: true }); await start(); await escape(false);
    assert.deepEqual(await state(), { fullscreen: false, modal: true, exitCalls: 0 });
    assert.equal(await page.evaluate(() => window.__exitNotifications), 0);
    await complete(0);
    await page.waitForFunction(() => window.__exitCalls === 1);
    assert.deepEqual(await state(), { fullscreen: true, modal: true, exitCalls: 1 });
    await page.evaluate(() => window.__completeExit());
    const after = await stopped(1);
    assert.equal(await page.evaluate(() => window.__exitNotifications), 1);
    return after;
  });
  await check('observed fullscreen exit closes even when the exit promise never settles', async () => {
    await presenter({ neverExitOnce: true }); await start(); await complete(0); await escape(false);
    assert.deepEqual(await state(), { fullscreen: true, modal: true, exitCalls: 1 });
    await page.evaluate(() => window.__observedExit());
    const after = await stopped(1);
    assert.equal(await page.evaluate(() => window.__exitNotifications), 1); return after;
  });
  await check('observed entry permits exit without waiting for an unsettled entry promise', async () => {
    await presenter({ neverEntryPromise: true }); await start(); await complete(0); await escape();
    return stopped(1);
  });
  await check('an unsettled exit returns usable presentation controls and permits explicit retry', async () => {
    await presenter({ neverExitOnce: true }); await start(); await complete(0); await escape(false);
    assert.deepEqual(await state(), { fullscreen: true, modal: true, exitCalls: 1 });
    // Product recovery is bounded; this does not simulate a successful exit.
    // Keep checking the real component's state until a subsequent real Escape works.
    await page.waitForTimeout(3100);
    assert.deepEqual(await state(), { fullscreen: true, modal: true, exitCalls: 1 });
    assert.equal(await page.evaluate(() => window.__exitNotifications), 0);
    await escape(); return stopped(2);
  });
  await check('entry with no promise or event completion can still close without hiding fullscreen', async () => {
    await presenter({ deferExit: true }); await start(); await escape(false);
    const after = await stopped(0);
    assert.equal(await page.evaluate(() => window.__exitNotifications), 1);
    return after;
  });
  await check('late entry after bounded close restores visible content until its observed exit', async () => {
    await complete(0);
    await page.waitForFunction(() => window.__exitCalls === 1);
    const pending = await page.evaluate(() => ({
      fullscreen: !!document.fullscreenElement, modal: !!document.querySelector('dialog:modal'),
      content: document.querySelector('dialog > div')?.childElementCount > 0,
    }));
    assert.deepEqual(pending, { fullscreen: true, modal: true, content: true });
    await page.evaluate(() => window.__completeExit());
    const after = await stopped(1);
    assert.equal(await page.evaluate(() => window.__exitNotifications), 1, 'one exit notification for the same presentation');
    return { pending, after };
  });
  await check('actual Presenter fallback, native-to-normal transition and test helper (window/permission boundaries simulated)', async () => {
    await page.goto(origin + '/?fallback');
    await page.evaluate(() => {
      let full = null; window.__exitNotifications = 0; window.__teacherNative = false;
      window.talaPresentation={preferDialog:()=>window.__teacherNative};
      Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => full });
      Element.prototype.requestFullscreen = function () {
        if (window.__teacherNative) return new Promise(()=>{}); // Actual Electron denial stays pending: calling it is a failing control.
        full = this; document.dispatchEvent(new Event('fullscreenchange')); return Promise.resolve();
      };
      document.exitFullscreen = () => { full = null; document.dispatchEvent(new Event('fullscreenchange')); return Promise.resolve(); };
    });
    await page.evaluate(traceRendererFullscreen);
    let native = false;
    const nativeEvents = [];
    let hiddenStop;
    const display = { x: 0, y: 0, width: 1280, height: 720 };
    const app = { evaluate: async (fn, arg) => {
      const wasNative=native;
      const simple = !native && await page.evaluate(() => !!document.fullscreenElement);
      const win = { id: 1, isDestroyed: () => false, isFullScreen: () => native, isSimpleFullScreen: () => simple,
        setFullScreen: value => { native = value; nativeEvents.push({ window: 1, event: value ? 'enter-full-screen' : 'leave-full-screen' }); }, getBounds: () => display,
        webContents: { getURL: () => page.url(), executeJavaScript: () => page.evaluate(() => !!document.fullscreenElement) } };
      const answer = await require('node:vm').runInNewContext('(' + fn.toString() + ')(electron, arg)', {
        process: { platform: 'darwin' }, __talaNativeFullscreenTrace: nativeEvents, arg, electron: { BrowserWindow: { getAllWindows: () => [win] },
          screen: { getDisplayMatching: () => ({ bounds: display }) } },
      });
      await page.evaluate(value => { window.__teacherNative = value; }, native);
      if(wasNative&&!native&&await page.locator('dialog:modal').count()){
        const since=performance.now();
        await page.waitForFunction(()=>{
          const button=document.querySelector('dialog:modal [data-presenter-controls] button');
          return button&&getComputedStyle(button).pointerEvents==='none'&&Number(getComputedStyle(button.closest('[data-presenter-controls]')).opacity)===0;
        },null,{timeout:5000});
        hiddenStop={elapsedMs:performance.now()-since,pointerEvents:'none',opacity:0,cause:'actual 2800ms Presenter inactivity timer plus CSS transition; no pointer input'};
      }
      return answer;
    } };
    const evidence = await checkTeacherNativePresenter(app, page, page.getByRole('button', { name: 'Start fixture presenter', exact: true }));
    assert.equal(evidence.cycles.length, 2);
    assert.equal(await page.evaluate(() => window.__exitNotifications), 3);
    assert.ok(hiddenStop,'regression must reach naturally hidden Stop controls');
    assert.equal(evidence.stopReadiness[0].before.pointerEvents,'none');
    assert.equal(evidence.stopReadiness[0].after.hitInside,true);
    return { simulatedWindowAndPermission: true, styleScope:'Presenter utilities generated by existing declared Tailwind; not full app visual acceptance',hiddenStop,evidence };
  });
  assert.deepEqual(report.pageErrors, []);
})().catch(error => { report.failure = { name: error.name, message: error.message, stack: error.stack }; console.error(error); process.exitCode = 1; })
  .finally(async () => {
    await browser?.close(); if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
    fs.rmSync(temp, { recursive: true, force: true });
    fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
  });
