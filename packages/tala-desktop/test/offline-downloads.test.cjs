'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { OfflineStore, hash } = require('../src/offline/store.cjs');
const { MaterialDownloads } = require('../src/offline/downloads.cjs');

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'tala-batch-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const keys = { alice: crypto.randomBytes(32), bob: crypto.randomBytes(32) };
  const auth = { account: 'alice' }, transport = { calls: [], fail: null, active: 0, peak: 0, hook: () => {} };
  const data = new Map(), packs = new Map();
  const storeConfig = { keyForScope: id => auth.account === id ? keys[id] : null };
  let store = new OfflineStore(root, storeConfig);
  const bytes = [crypto.randomBytes(140000), Buffer.from('shared font'), Buffer.from('guide text'), Buffer.from('slideshow text')];
  for (let week = 1; week <= 2; week++) {
    const packId = `sci26-g5-t2-w0${week}`, language = 'en';
    const assets = bytes.map(b => ({ sha256: hash(b), bytes: b.length,
      path: `/api/v1/packs/offline/${packId}/assets/${hash(b)}?lang=en` }));
    for (let i = 0; i < bytes.length; i++) data.set(assets[i].sha256, bytes[i]);
    packs.set(packId, { packId, language, assets, materials: ['plan', 'guide', 'slides'].map((kind, i) => ({
      schema: 1, kind, id: `${packId}:${kind}`, language, title: 'Synthetic download test', revision: hash(kind + packId),
      document: assets[i === 0 ? 0 : i + 1].sha256, assets: [assets[i === 0 ? 0 : i + 1].sha256, assets[1].sha256],
    })) });
  }
  const config = () => ({ store, scope: () => auth.account, validatePack: p => p,
    fetch: async url => {
      const u = new URL(url, 'https://fixture.invalid'), p = u.pathname.split('/');
      if (p.length === 6) return { ok: true, json: async () => packs.get(p[5]) };
      const digest = p[7], offset = Number(u.searchParams.get('offset') || 0);
      transport.calls.push({ digest, offset });
      if (transport.fail === digest) return { ok: false };
      return { ok: true, body: (async function* () {
        transport.active++; transport.peak = Math.max(transport.peak, transport.active);
        try {
          const b = data.get(digest);
          for (let n = offset; n < b.length; n += 65536) {
            await new Promise(resolve => setImmediate(resolve));
            yield b.subarray(n, n + 65536); transport.hook(digest, n + 65536);
          }
        } finally { transport.active--; }
      })() };
    } });
  return { auth, transport, packs, data, get store() { return store; },
    selection: [...packs.keys()].map(packId => ({ packId, language: 'en' })),
    manager: () => new MaterialDownloads(config()),
    reopen: () => { store = new OfflineStore(root, storeConfig); return new MaterialDownloads(config()); } };
}

test('batch previews/counts deduplicate payloads across language editions and fetch each file once', async t => {
  const f = await fixture(t), manager = f.manager();
  const p = await manager.prepare([...f.selection, f.selection[0]]);
  assert.equal(p.languageEditions, 2); assert.equal(p.materials, 6); assert.equal(p.uniqueFiles, 4);
  assert.equal(p.logicalBytes, [...f.data.values()].reduce((n,b) => n + b.length, 0));
  assert.equal(p.remainingBytes, p.logicalBytes);
  const done = await manager.start();
  assert.equal(done.state, 'saved'); assert.equal(done.savedMaterials, 6); assert.equal(done.bytes, done.totalBytes);
  assert.equal(f.transport.calls.length, 4); assert.ok(f.transport.peak <= 2);
  const cold = f.reopen();
  assert.equal((await cold.prepare(f.selection)).remainingBytes, 0);
  assert.equal((await cold.start()).state, 'saved'); assert.equal(f.transport.calls.length, 4);
});

test('pause and cold resume retain real chunks, while cancel never deletes completed materials', async t => {
  const f = await fixture(t), manager = f.manager();
  await manager.prepare(f.selection);
  let paused;
  f.transport.hook = (digest, offset) => {
    if (f.data.get(digest).length > 65536 && offset >= 65536 && !paused) paused = manager.pause();
  };
  assert.equal((await manager.start()).state, 'paused'); await paused;
  const cold = f.reopen(); f.transport.hook = () => {};
  assert.equal((await cold.progress()).state,'paused','cold start offers the persisted interrupted job');
  const estimate = await cold.resumePreview(); assert.ok(estimate.remainingBytes < estimate.logicalBytes);
  assert.equal((await cold.start()).state, 'saved');
  assert.ok(f.transport.calls.some(c => c.offset === 65536));
  await cold.pause(true);
  assert.equal((await f.store.list('alice')).length, 6);
});

test('one failed asset leaves successful material pointers and retry fetches only missing files', async t => {
  const f = await fixture(t), manager = f.manager();
  const p = f.packs.get(f.selection[0].packId);
  f.transport.fail = p.assets[3].sha256;
  await manager.prepare(f.selection);
  const result = await manager.start(); assert.equal(result.state, 'failed');
  // The guide and shared font finish before the final slideshow request fails.
  const guide = await f.store.inspect('alice', p.materials[1].id); assert.equal(guide.state, 'saved');
  const before = f.transport.calls.filter(c => c.digest === p.assets[2].sha256).length;
  f.transport.fail = null; const cold = f.reopen(); await cold.resumePreview();
  assert.equal((await cold.start()).state, 'saved');
  assert.equal(f.transport.calls.filter(c => c.digest === p.assets[2].sha256).length, before);
});

test('account switching revokes active work and cannot expose another account job or content', async t => {
  const f = await fixture(t), manager = f.manager();
  await manager.prepare(f.selection);
  f.transport.hook = () => { manager.revoke(); f.auth.account = 'bob'; };
  const r = await manager.start(); assert.equal(r.state, 'paused');
  assert.deepEqual(await f.store.list('bob'), []);
  assert.equal(await manager.progress(),null,'another account cannot see the old account job');
  await assert.rejects(f.reopen().resumePreview(), e => e.code === 'no_pending_material');
  f.auth.account = 'alice'; f.transport.hook = () => {};
  const cold = f.reopen(); await cold.resumePreview(); assert.equal((await cold.start()).state, 'saved');
});
test('new inventory marks an update without discarding the verified old material',async t=>{
  const f=await fixture(t),p=f.packs.get(f.selection[0].packId);
  p.materials.forEach(m=>{m.id=`pack:${p.packId}:en:${m.kind}`;});
  const manager=f.manager();await manager.prepare([f.selection[0]]);await manager.start();
  const old=await manager.inspect(p.materials[0].id);assert.equal(old.state,'saved');
  p.materials.forEach(m=>{m.revision=hash('changed:'+m.revision);});
  await manager.checkUpdates();const updated=await manager.inspect(p.materials[0].id);
  assert.equal(updated.state,'update-available');assert.equal(updated.saved.revision,old.saved.revision);
  assert.deepEqual(await f.store.read('alice',old.saved.id,old.saved.document),f.data.get(old.saved.document));
  await manager.prepare([f.selection[0]]);await manager.start();assert.equal((await manager.inspect(p.materials[0].id)).state,'saved');
});

test('failed metadata persistence ends the job instead of leaving a false downloading state', async t => {
  const f = await fixture(t), manager = f.manager(); await manager.prepare(f.selection);
  f.store.plan = async () => { throw Object.assign(new Error('unavailable'), { code: 'storage_unavailable' }); };
  const r = await manager.start(); assert.equal(r.state, 'failed'); assert.equal(manager.busy(), false);
  assert.equal(r.failed[0].code, 'storage_unavailable'); assert.equal(f.transport.calls.length, 0);
});
