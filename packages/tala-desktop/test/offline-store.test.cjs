'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { OfflineStore, hash } = require('../src/offline/store.cjs');

async function fixture(t, options = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'tala-offline-test-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const keys = { alice: crypto.randomBytes(32), bob: crypto.randomBytes(32) };
  const auth = { active: 'alice' };
  const config = { keyForScope: scope => auth.active === scope ? keys[scope] : null, ...options };
  return { root, auth, store: new OfflineStore(root, config), reopen: () => new OfflineStore(root, config) };
}
function material(id, kind, bytes, extra = []) {
  const asset = { sha256: hash(bytes), bytes: bytes.length };
  return { schema: 1, id, kind, language: 'en', title: 'Synthetic local test only',
    revision: hash(Buffer.concat([bytes, Buffer.from(id)])), document: asset.sha256, assets: [asset, ...extra] };
}
function source(bytes, seen = []) {
  return async ({ offset }) => { seen.push(offset); return { offset, chunks: [bytes.subarray(offset)] }; };
}
async function save(store, value, bytes) {
  await store.plan('alice', value);
  await store.download('alice', value.assets[0], source(bytes));
  await store.commit('alice', value.id);
}
const rejects = (promise, code) => assert.rejects(promise, e => e.code === code);

for (const kind of ['plan', 'guide', 'slides']) {
  test(`${kind}: cold store reopens verified content without a network transport`, async t => {
    const f = await fixture(t), bytes = Buffer.from(`private ${kind} sample with Unicode: π, ü, mga aralin`);
    const value = material(kind, kind, bytes);
    await save(f.store, value, bytes);
    const cold = f.reopen();
    assert.equal((await cold.inspect('alice', kind)).state, 'saved');
    assert.deepEqual(await cold.read('alice', kind, value.document), bytes);
    const auth = await cold.access('alice');
    const stored = await fs.readFile(path.join(auth.base, 'blobs', value.document + '.tala'));
    assert.equal(stored.includes(bytes), false, 'plaintext must not be retained');
    f.auth.active = 'bob';
    await rejects(cold.read('alice', kind, value.document), 'access_denied');
    assert.deepEqual(await cold.list('bob'), []);
    f.auth.active = 'alice';
    assert.deepEqual(await cold.read('alice', kind, value.document), bytes, 'switching accounts does not delete saves');
    await cold.remove('alice', kind);
    assert.equal((await cold.inspect('alice', kind)).state, 'online-only');
    await rejects(cold.read('alice', kind, value.document), 'access_denied');
  });
}

test('interruption and torn final record resume from authenticated bytes after restart', async t => {
  const f = await fixture(t), bytes = crypto.randomBytes(180000), value = material('resume', 'guide', bytes);
  await f.store.plan('alice', value);
  await assert.rejects(f.store.download('alice', value.assets[0], async ({ offset }) => ({ offset,
    chunks: (async function* () { yield bytes.subarray(0, 80000); throw new Error('network_lost'); })(),
  })), /network_lost/);
  assert.equal((await f.store.inspect('alice', value.id)).partialBytes, 65536);
  const auth = await f.store.access('alice');
  await fs.appendFile(path.join(auth.base, 'partial', value.document + '.tala'), Buffer.from([0, 1]));
  const cold = f.reopen(), seen = [];
  await cold.download('alice', value.assets[0], source(bytes, seen));
  assert.deepEqual(seen, [65536]);
  await cold.commit('alice', value.id);
  assert.deepEqual(await cold.read('alice', value.id, value.document), bytes);
});

test('a failed replacement and unrelated removal preserve the last good copy', async t => {
  const f = await fixture(t), old = Buffer.from('last good guide'), next = Buffer.from('replacement guide');
  const before = material('versioned', 'guide', old), after = material('versioned', 'guide', next);
  await save(f.store, before, old);
  await f.store.plan('alice', after);
  await rejects(f.store.commit('alice', after.id), 'partial');
  await f.store.remove('alice', 'unrelated');
  assert.equal((await f.store.inspect('alice', after.id)).state, 'update-available');
  assert.deepEqual(await f.store.read('alice', before.id, before.document), old);
  await f.store.download('alice', after.assets[0], source(next));
  // Even completed transfers do not replace the selected version until commit.
  assert.deepEqual(await f.store.read('alice', before.id, before.document), old);
  await f.store.commit('alice', after.id);
  assert.deepEqual(await f.reopen().read('alice', after.id, after.document), next);
  await rejects(f.store.read('alice', before.id, before.document), 'access_denied');
});

test('shared assets fetch once and survive removal while another material references them', async t => {
  const f = await fixture(t), bytes = Buffer.from('one shared illustration');
  const a = material('plan', 'plan', bytes), b = material('slides', 'slides', bytes), seen = [];
  await f.store.plan('alice', a); await f.store.plan('alice', b);
  await Promise.all([f.store.download('alice', a.assets[0], source(bytes, seen)), f.store.download('alice', b.assets[0], source(bytes, seen))]);
  assert.deepEqual(seen, [0]);
  await f.store.commit('alice', a.id); await f.store.commit('alice', b.id);
  await f.store.remove('alice', a.id);
  assert.deepEqual(await f.store.read('alice', b.id, b.document), bytes);
  await f.store.download('alice', b.assets[0], async () => assert.fail('valid files must not be fetched again'));
});

test('hash failure, wrong resume offset and missing dependencies never become saved', async t => {
  const f = await fixture(t), good = Buffer.from('correct content'), bad = Buffer.from('corrupt content');
  const value = material('bad', 'slides', good);
  await f.store.plan('alice', value);
  await rejects(f.store.download('alice', value.assets[0], source(bad)), 'integrity_failed');
  await rejects(f.store.commit('alice', value.id), 'partial');
  // A complete but bad partial is discarded; retry starts at zero.
  const seen = [];
  await f.store.download('alice', value.assets[0], source(good, seen));
  assert.deepEqual(seen, [0]);
  await f.store.commit('alice', value.id);
  const other = Buffer.from('other dependency'), next = material('offset', 'plan', other);
  await f.store.plan('alice', next);
  await rejects(f.store.download('alice', next.assets[0], async () => ({ offset: 1, chunks: [other] })), 'range_mismatch');
  await rejects(f.store.commit('alice', next.id), 'partial');
});

test('quota rejection has no network side effect and preserves previous successful materials', async t => {
  let available = 1000000;
  const f = await fixture(t, { availableBytes: async () => available });
  const old = Buffer.from('kept'), value = material('kept', 'plan', old);
  await save(f.store, value, old);
  const next = Buffer.from('will not fit'), pending = material('full', 'guide', next);
  await f.store.plan('alice', pending); available = 0;
  await rejects(f.store.download('alice', pending.assets[0], async () => assert.fail('no request if storage is full')), 'storage_full');
  assert.deepEqual(await f.reopen().read('alice', value.id, value.document), old);
  assert.equal((await f.store.inspect('alice', pending.id)).state, 'online-only');
});

test('cancellation and an account switch stop writes; explicit resume retains verified chunks', async t => {
  const f = await fixture(t), bytes = crypto.randomBytes(140000), value = material('cancel', 'slides', bytes);
  await f.store.plan('alice', value);
  const controller = new AbortController();
  await rejects(f.store.download('alice', value.assets[0], source(bytes), { signal: controller.signal,
    onProgress: p => { if (p.bytes >= 65536) controller.abort(); } }), 'cancelled');
  assert.equal((await f.store.inspect('alice', value.id)).partialBytes, 65536);
  await rejects(f.reopen().download('alice', value.assets[0], async ({ offset }) => ({ offset,
    chunks: (async function* () { f.auth.active = 'bob'; yield bytes.subarray(offset); })(),
  })), 'access_denied');
  f.auth.active = 'alice';
  await f.reopen().download('alice', value.assets[0], source(bytes));
  await f.store.commit('alice', value.id);
  assert.deepEqual(await f.store.read('alice', value.id, value.document), bytes);
});

test('tampered ciphertext and unsafe symlinks are rejected', async t => {
  const f = await fixture(t), bytes = Buffer.from('verified sample'), value = material('tamper', 'plan', bytes);
  await save(f.store, value, bytes);
  const auth = await f.store.access('alice'), file = path.join(auth.base, 'blobs', value.document + '.tala');
  const encrypted = await fs.readFile(file); encrypted[encrypted.length - 1] ^= 1; await fs.writeFile(file, encrypted);
  assert.equal((await f.reopen().inspect('alice', value.id)).state, 'failed');
  await rejects(f.reopen().read('alice', value.id, value.document), 'integrity_failed');
  if (process.platform !== 'win32') {
    await fs.unlink(file); await fs.symlink(path.join(f.root, 'outside'), file);
    await rejects(f.store.download('alice', value.assets[0], source(bytes)), 'unsafe_path');
  }
});
