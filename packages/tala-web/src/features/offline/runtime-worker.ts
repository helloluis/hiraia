/** Public reader runtime only. Material bytes/account data live in a separate,
 * account-scoped store; this worker must never cache API or authenticated replies. */
export const OFFLINE_RUNTIME_VERSION = 1;
export const OFFLINE_RUNTIME_DISABLED = false;

export function offlineWorkerSource(version = OFFLINE_RUNTIME_VERSION, disabled = OFFLINE_RUNTIME_DISABLED, build = 'manual') {
  return `'use strict';
const VERSION = ${JSON.stringify(version)};
const BUILD = ${JSON.stringify(build)};
const DISABLED = ${JSON.stringify(disabled)};
const PREFIX = 'tala-offline-runtime-';
const CONTROL = 'tala-offline-control';
const POINTER = new URL('/offline-worker/active', self.location.origin).href;
const CANDIDATE = new URL('/offline-worker/candidate/' + VERSION + '/' + BUILD, self.location.origin).href;
const ENTRY = new URL('/offline', self.location.origin).href;
let installedCache = null;
const ENTRY_PATHS = new Set(['/offline', '/offline/']);
const immutable = url => url.origin === self.location.origin && url.pathname.startsWith('/_next/static/') && !url.search && !url.hash;
const hex = bytes => [...new Uint8Array(bytes)].map(n => n.toString(16).padStart(2, '0')).join('');
async function current() {
  const response = await (await caches.open(CONTROL)).match(POINTER);
  const value = response && await response.json();
  return value && typeof value.cache === 'string' && value.cache.startsWith(PREFIX) ? value.cache : null;
}
async function install() {
  if (DISABLED) { await self.skipWaiting(); return; }
  // The entry is a force-static, public page. Never send the teacher's cookie.
  const response = await fetch(ENTRY, { credentials: 'omit', cache: 'reload', redirect: 'error' });
  if (!response.ok || !response.headers.get('content-type')?.includes('text/html') || response.headers.has('set-cookie')) throw new Error('offline_entry_unavailable');
  const html = await response.text();
  if (!html.includes('data-tala-offline-entry')) throw new Error('offline_entry_invalid');
  const name = PREFIX + VERSION + '-' + hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(html)));
  const cache = await caches.open(name);
  try {
    const urls = new Set();
    for (const match of html.matchAll(/(?:src|href)="([^"<>]+)"/g)) {
      const url = new URL(match[1].replace(/&amp;/g, '&'), ENTRY);
      if (immutable(url)) urls.add(url.href);
    }
    if (!urls.size || urls.size > 120) throw new Error('offline_runtime_invalid');
    // Bounded transfer; no background library prefetch.
    for (const url of urls) {
      const asset = await fetch(url, { credentials: 'omit', cache: 'reload', redirect: 'error' });
      if (!asset.ok || asset.headers.has('set-cookie')) throw new Error('offline_runtime_unavailable');
      await cache.put(url, asset);
    }
    await cache.put(ENTRY, new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
    // Installation is not activation. An older worker may still be activating,
    // so never change the active pointer or remove its cache in this phase.
    installedCache = name;
    await (await caches.open(CONTROL)).put(CANDIDATE, new Response(JSON.stringify({ cache: name })));
  } catch (error) {
    if (name !== await current()) await caches.delete(name);
    throw error;
  }
  await self.skipWaiting();
}
self.addEventListener('install', event => event.waitUntil(install()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  if (DISABLED) {
    for (const name of await caches.keys()) if (name.startsWith(PREFIX) || name === CONTROL) await caches.delete(name);
    await self.registration.unregister(); return;
  }
  const control = await caches.open(CONTROL);
  const candidate = installedCache || (await (await control.match(CANDIDATE))?.json())?.cache;
  if (typeof candidate !== 'string' || !candidate.startsWith(PREFIX) || !await (await caches.open(candidate)).match(ENTRY)) throw new Error('offline_runtime_incomplete');
  const previous = await current();
  await control.put(POINTER, new Response(JSON.stringify({ cache: candidate })));
  // Remove only the previous active cache, never a newer worker's staged cache.
  if (previous && previous !== candidate) await caches.delete(previous);
  await self.clients.claim();
})()));
self.addEventListener('fetch', event => {
  if (DISABLED || event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  // No API, account, auth, cloud-sync, other navigation or foreign response cache.
  const entry = url.origin === self.location.origin && ENTRY_PATHS.has(url.pathname) && event.request.mode === 'navigate';
  if (!entry && !immutable(url)) return;
  event.respondWith((async () => {
    const name = await current();
    const hit = name && await (await caches.open(name)).match(entry ? ENTRY : url.href);
    if (hit) return hit;
    return fetch(event.request);
  })());
});
`;
}

export async function registerOfflineRuntime() {
  if (!('serviceWorker' in navigator)) throw new Error('offline_runtime_unsupported');
  // Different web builds must install a new public reader even when this worker's
  // implementation is unchanged. Bind its script to this page's immutable runtime.
  const scripts=[...document.scripts].map(s=>new URL(s.src||location.href)).filter(u=>u.origin===location.origin&&u.pathname.startsWith('/_next/static/')&&!u.search).map(u=>u.pathname).sort();
  if(!scripts.length)throw new Error('offline_runtime_unavailable');
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(scripts.join('\n')));
  const build=[...new Uint8Array(bytes)].map(n=>n.toString(16).padStart(2,'0')).join('');
  const registration = await navigator.serviceWorker.register(`/offline-worker?build=${build}`, { scope: '/offline/', updateViaCache: 'none' });
  // navigator.serviceWorker.ready refers to the current scope (e.g. /settings),
  // not this narrow reader scope. Observe this registration instead.
  if (registration.active && !registration.installing && !registration.waiting) return registration;
  const worker = registration.installing || registration.waiting;
  if (!worker) throw new Error('offline_runtime_unavailable');
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error('offline_runtime_timeout')), 30000);
    const changed = () => {
      if (worker.state === 'activated') finish();
      if (worker.state === 'redundant') finish(new Error('offline_runtime_unavailable'));
    };
    function finish(error?: Error) {
      clearTimeout(timer); worker!.removeEventListener('statechange', changed);
      error ? reject(error) : resolve();
    }
    worker.addEventListener('statechange', changed); changed();
  });
  return registration;
}
