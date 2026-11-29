// Actual React components in Chromium. IPC and fullscreen timing are simulated;
// this is a deterministic regression check, not native storage/OS evidence.
const path = require('node:path'), fs = require('node:fs'), os = require('node:os'), http = require('node:http');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { chromium } = require('playwright');
const { eventually } = require('./async-state.cjs');
const root = path.resolve(__dirname, '../../..'), web = path.join(root, 'packages/tala-web');
const dependencyWeb = require('../scripts/checkin.cjs').fixturePaths().web;
const webRequire = createRequire(path.join(dependencyWeb, 'package.json'));
// Resolve the build tool through the already-declared, locked tsx toolchain.
const esbuild = createRequire(webRequire.resolve('tsx/package.json'))('esbuild');
const output = process.argv[2];
if (!output) throw new Error('Provide an external evidence JSON output path');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'tala-interactions-'));
const report = { kind: 'actual React components in Chromium; simulated IPC and fullscreen timing', results: [], pageErrors: [] };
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
    function UI(){const ref=useRef(null);if(location.search==='?pack')return <PackLocalMaterials detail={{content:{packId:'math26-g5-t2-w10'},language:'en'} as any}/>;
      return <><button onClick={()=>ref.current.start(0)}>Start fixture presenter</button><button onClick={()=>window.__afterClicks++}>After presenter</button>
        <Presenter ref={ref} view={{layouts:[],title:'Synthetic transition fixture',kind:'pack'} as any}/></>;}
    createRoot(document.getElementById('app')).render(<LangProvider initial="en"><UI/></LangProvider>);`;
  const core = require(path.join(root, 'packages/tala-core/package.json')).exports;
  await esbuild.build({ stdin: { contents: code, resolveDir: web, sourcefile: 'interaction.tsx', loader: 'tsx' },
    outfile: path.join(temp, 'app.js'), bundle: true, platform: 'browser', format: 'iife', target: 'chrome134', jsx: 'automatic', minify: true,
    tsconfig: path.join(web, 'tsconfig.json'), define: { 'process.env.NODE_ENV': '"production"' },
    nodePaths: [path.join(dependencyWeb, 'node_modules'), path.resolve(dependencyWeb, '../../node_modules')],
    alias: { '@/data/session': path.join(temp, 'session.ts'), ...Object.fromEntries(Object.entries(core).map(([key, value]) =>
      ['@hiraia/tala-core' + (key === '.' ? '' : key.slice(1)), path.resolve(root, 'packages/tala-core', value)])) },
    plugins: [{ name: 'unused-next', setup(build) { build.onResolve({ filter: /^next\/(link|navigation)$/ }, args => ({ path: webRequire.resolve(args.path), sideEffects: false })); } }] });
  server = http.createServer((req, res) => {
    if (req.url === '/app.js') { res.writeHead(200, { 'Content-Type': 'application/javascript' }); res.end(fs.readFileSync(path.join(temp, 'app.js'))); }
    else { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<!doctype html><html><body><div id="app"></div><script src="/app.js"></script></body></html>'); }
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
  async function presenter() {
    await page.goto(origin + '/?present');
    await page.evaluate(() => {
      let full = null; window.__exitCalls = 0; window.__entries = [];
      Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => full });
      document.exitFullscreen = async () => { window.__exitCalls++; full = null; document.dispatchEvent(new Event('fullscreenchange')); };
      HTMLElement.prototype.requestFullscreen = function () { return new Promise(resolve => {
        window.__entries.push(() => { full = this; document.dispatchEvent(new Event('fullscreenchange')); resolve(); });
      }); };
    });
  }
  const start = async () => { await page.getByRole('button', { name: 'Start fixture presenter', exact: true }).click(); await page.locator('dialog[open]').waitFor(); };
  const complete = index => page.evaluate(index => window.__entries[index](), index);
  const escape = async () => { await page.keyboard.press('Escape'); await page.locator('dialog[open]').waitFor({ state: 'hidden' }); };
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
    await presenter(); await start(); await escape(); await complete(0); return stopped(1);
  });
  await check('presentation can be reopened after a late exit', async () => {
    await start(); await complete(1); await escape(); return stopped(2);
  });
  await check('a late old entry does not close an active new presentation', async () => {
    await presenter(); await start(); await escape(); await start(); await complete(0);
    const active = await state(); assert.deepEqual(active, { fullscreen: true, modal: true, exitCalls: 0 });
    await complete(1); await escape(); return { active, stopped: await stopped(1) };
  });
  assert.deepEqual(report.pageErrors, []);
})().catch(error => { report.failure = { name: error.name, message: error.message, stack: error.stack }; console.error(error); process.exitCode = 1; })
  .finally(async () => {
    await browser?.close(); if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
    fs.rmSync(temp, { recursive: true, force: true });
    fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
  });
