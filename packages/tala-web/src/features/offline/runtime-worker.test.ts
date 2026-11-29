import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { offlineWorkerSource } from './runtime-worker';

function harness(disabled = false, existing?: Map<string, Map<string, Response>>, build='manual') {
  const stores = existing || new Map<string, Map<string, Response>>();
  const requested: Array<{ url: string; credentials?: string }> = [];
  const listeners = new Map<string, (e: any) => void>();
  let unregistered = false;
  const caches = {
    async open(name: string) {
      if (!stores.has(name)) stores.set(name, new Map());
      const cache = stores.get(name)!;
      return { match: async (key: string) => cache.get(key)?.clone(), put: async (key: string, value: Response) => { cache.set(key, value.clone()); } };
    },
    keys: async () => [...stores.keys()], delete: async (name: string) => stores.delete(name),
  };
  const context = vm.createContext({ URL, Response, TextEncoder, crypto: webcrypto, caches,
    fetch: async (url: string, options?: { credentials: string }) => {
      requested.push({ url: String(url), credentials: options?.credentials });
      if (url === 'https://tala.test/offline') return new Response('<main data-tala-offline-entry>'+build+'</main><script src="/_next/static/abc/reader.js"></script><link href="/_next/static/abc/style.css">', { headers: { 'Content-Type': 'text/html' } });
      if (String(url).startsWith('https://tala.test/_next/static/')) return new Response('static runtime');
      throw new Error('unexpected network access');
    },
    self: { location: { origin: 'https://tala.test' }, addEventListener: (name: string, fn: (e: any) => void) => listeners.set(name, fn),
      skipWaiting: async () => {}, clients: { claim: async () => {} }, registration: { unregister: async () => { unregistered = true; } } },
  });
  new vm.Script(offlineWorkerSource(disabled ? 2 : 1, disabled, build)).runInContext(context);
  async function lifecycle(name: string) { let work: Promise<void> | undefined; listeners.get(name)!({ waitUntil: (p: Promise<void>) => { work = p; } }); await work; }
  async function request(path: string, mode = 'cors') {
    let response: Promise<Response> | undefined;
    listeners.get('fetch')!({ request: { method: 'GET', url: new URL(path, 'https://tala.test').href, mode, credentials: 'include' }, respondWith: (p: Promise<Response>) => { response = p; } });
    return response ? await response : null;
  }
  return { stores, requested, lifecycle, request, unregistered: () => unregistered };
}

test('worker stores only public reader/immutable runtime; APIs and other pages pass through', async () => {
  const h = harness(); await h.lifecycle('install'); await h.lifecycle('activate');
  assert.equal(h.requested.length, 3);
  assert.ok(h.requested.every(r => r.credentials === 'omit'));
  assert.match(await (await h.request('/offline/', 'navigate'))!.text(), /data-tala-offline-entry/);
  assert.equal(await (await h.request('/_next/static/abc/reader.js'))!.text(), 'static runtime');
  for (const accountState of ['signed out', 'signed in', 'logged out', 'switched account']) {
    for (const path of ['/api/v1/auth/me', '/api/v1/sync/pull', '/api/v1/packs/index', '/week', '/library']) {
      assert.equal(await h.request(path, path.startsWith('/api') ? 'cors' : 'navigate'), null, accountState);
    }
  }
  assert.equal(h.requested.length, 3, 'handler did not fetch or cache auth/API data');
});

test('new disabled version unregisters and clears runtime only, without touching material storage', async () => {
  const h = harness(); await h.lifecycle('install'); await h.lifecycle('activate');
  h.stores.set('unrelated-site-cache', new Map());
  const kill = harness(true, h.stores); await kill.lifecycle('install'); await kill.lifecycle('activate');
  assert.equal(kill.unregistered(), true);
  assert.deepEqual([...h.stores.keys()], ['unrelated-site-cache']);
  assert.equal(await kill.request('/offline/', 'navigate'), null);
  assert.equal(kill.requested.length, 0);
});
test('a changed immutable web runtime produces different worker bytes without widening scope',()=>{
  const first=offlineWorkerSource(1,false,'a'.repeat(64)),second=offlineWorkerSource(1,false,'b'.repeat(64));
  assert.notEqual(first,second);assert.match(first,/const BUILD = "a{64}"/);
  assert.match(second,/const ENTRY_PATHS = new Set\(\['\/offline', '\/offline\/'\]\)/);
});
test('a staged successor cannot lose its cache to an older activation; only activation changes the pointer',async()=>{
  const first=harness(false,undefined,'first');await first.lifecycle('install');await first.lifecycle('activate');
  const second=harness(false,first.stores,'second');await second.lifecycle('install');
  const pointer=()=>first.stores.get('tala-offline-control')!.get('https://tala.test/offline-worker/active')!.clone().json();
  const before=await pointer();
  const third=harness(false,first.stores,'third');await third.lifecycle('install');
  assert.deepEqual(await pointer(),before,'installation must not select incomplete/unactivated source');
  const staged=[...first.stores.keys()].filter(n=>n.startsWith('tala-offline-runtime-'));
  assert.equal(staged.length,3);
  await second.lifecycle('activate');
  assert.equal([...first.stores.keys()].filter(n=>n.startsWith('tala-offline-runtime-')).length,2,'newer candidate remains intact');
  await third.lifecycle('activate');
  assert.match(await (await third.request('/offline/','navigate'))!.text(),/>third</);
  assert.equal([...first.stores.keys()].filter(n=>n.startsWith('tala-offline-runtime-')).length,1);
});
