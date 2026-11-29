'use strict';
// App-managed content only. The main process supplies the authenticated scope and
// its key; neither a renderer nor a material manifest may choose a filesystem path.
// Each encrypted chunk is independently authenticated so interrupted downloads
// resume after a cold process restart without keeping plaintext partial files.
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { MaterialError } = require('./errors.cjs');

const MAGIC = Buffer.from('TALAOFF1\n');
const MAX_CHUNK = 1024 * 1024;
const TRANSFER_CHUNK = 64 * 1024;
const MAX_ASSET = 128 * 1024 * 1024;
const SHA = /^[a-f0-9]{64}$/;
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
function assetDescriptor(value) {
  if (!value || !SHA.test(value.sha256) || !Number.isSafeInteger(value.bytes) || value.bytes < 1 || value.bytes > MAX_ASSET) {
    throw new MaterialError('invalid_asset');
  }
  return { sha256: value.sha256, bytes: value.bytes };
}
function manifest(value) {
  if (!value || value.schema !== 1 || typeof value.id !== 'string' || !value.id.length || value.id.length > 240 ||
      !SHA.test(value.revision) || !['plan', 'guide', 'slides', 'file'].includes(value.kind) ||
      !['en', 'fil'].includes(value.language) || typeof value.title !== 'string' || !value.title.trim() || value.title.length > 500 ||
      !Array.isArray(value.assets) || !value.assets.length || value.assets.length > 512 || !SHA.test(value.document)) {
    throw new MaterialError('invalid_manifest');
  }
  const assets = value.assets.map(assetDescriptor);
  if (new Set(assets.map(a => a.sha256)).size !== assets.length || !assets.some(a => a.sha256 === value.document)) throw new MaterialError('invalid_manifest');
  // Content/provenance is in the hashed document, never executable manifest data.
  return { schema: 1, id: value.id, revision: value.revision, kind: value.kind,
    language: value.language, title: value.title, document: value.document, assets };
}
function encrypt(key, bytes, aad) {
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(Buffer.from(aad));
  const encrypted = Buffer.concat([cipher.update(bytes), cipher.final()]);
  const size = Buffer.alloc(4); size.writeUInt32BE(bytes.length);
  return Buffer.concat([size, nonce, encrypted, cipher.getAuthTag()]);
}
function decrypt(key, bytes, aad) {
  if (bytes.length < 32) throw new MaterialError('integrity_failed');
  const size = bytes.readUInt32BE(0);
  if (size > MAX_CHUNK || bytes.length !== size + 32) throw new MaterialError('integrity_failed');
  try {
    const cipher = crypto.createDecipheriv('aes-256-gcm', key, bytes.subarray(4, 16));
    cipher.setAAD(Buffer.from(aad)); cipher.setAuthTag(bytes.subarray(-16));
    return Buffer.concat([cipher.update(bytes.subarray(16, -16)), cipher.final()]);
  } catch { throw new MaterialError('integrity_failed'); }
}
async function directory(file) {
  await fs.mkdir(file, { recursive: true, mode: 0o700 });
  if (!(await fs.lstat(file)).isDirectory() || (await fs.lstat(file)).isSymbolicLink()) throw new MaterialError('unsafe_path');
}
async function regular(file) {
  const info = await fs.lstat(file).catch(e => { if (e.code === 'ENOENT') return null; throw e; });
  if (info && (!info.isFile() || info.isSymbolicLink())) throw new MaterialError('unsafe_path');
  return info;
}
async function atomic(file, bytes) {
  await directory(path.dirname(file));
  const temp = file + '.write-' + crypto.randomUUID();
  let handle;
  try {
    handle = await fs.open(temp, 'wx', 0o600);
    await handle.writeFile(bytes); await handle.sync(); await handle.close(); handle = null;
    await regular(file);
    await fs.rename(temp, file);
    await syncDirectory(path.dirname(file));
  } finally {
    await handle?.close();
    await fs.unlink(temp).catch(e => { if (e.code !== 'ENOENT') throw e; });
  }
}
async function syncDirectory(folder) {
  // POSIX directory sync makes renames durable; Windows does not expose it.
  if (process.platform === 'win32') return;
  const parent = await fs.open(folder, 'r');
  try { await parent.sync(); } finally { await parent.close(); }
}

class OfflineStore {
  constructor(root, { keyForScope, availableBytes } = {}) {
    if (!path.isAbsolute(root) || typeof keyForScope !== 'function') throw new MaterialError('invalid_store');
    this.root = root;
    this.keyForScope = keyForScope;
    this.availableBytes = availableBytes || (async () => {
      const stat = await fs.statfs(this.root);
      return Number(stat.bavail) * Number(stat.bsize);
    });
    this.writes = new Map();
    this.flights = new Map();
    this.reserved = 0;
  }
  async access(scope) {
    if (typeof scope !== 'string' || !/^(public|[a-zA-Z0-9-]{1,100})$/.test(scope)) throw new MaterialError('access_denied');
    const key = await this.keyForScope(scope);
    if (!Buffer.isBuffer(key) || key.length !== 32) throw new MaterialError('access_denied');
    const id = hash(scope);
    const base = path.join(this.root, 'accounts', id);
    await directory(this.root); await directory(path.join(this.root, 'accounts')); await directory(base);
    return { key, id, base };
  }
  async serial(scope, fn) {
    const previous = this.writes.get(scope) || Promise.resolve();
    const next = previous.catch(() => {}).then(fn);
    this.writes.set(scope, next);
    try { return await next; } finally { if (this.writes.get(scope) === next) this.writes.delete(scope); }
  }
  async metadata(scope, type, id, value) {
    const auth = await this.access(scope), name = hash(id);
    const file = path.join(auth.base, type, name + '.tala');
    const aad = `${auth.id}:${type}:${name}`;
    if (value !== undefined) {
      const bytes = Buffer.from(JSON.stringify(manifest(value)));
      if (bytes.length > MAX_CHUNK) throw new MaterialError('invalid_manifest');
      await atomic(file, encrypt(auth.key, bytes, aad));
      return value;
    }
    const info = await regular(file);
    if (!info) return null;
    if (info.size > MAX_CHUNK + 32) throw new MaterialError('integrity_failed');
    try {
      const bytes = await fs.readFile(file);
      const result = manifest(JSON.parse(decrypt(auth.key, bytes, aad).toString('utf8')));
      if (result.id !== id) throw new MaterialError('integrity_failed');
      return result;
    } catch (e) { if (e instanceof MaterialError) throw e; throw new MaterialError('integrity_failed'); }
  }
  async plan(scope, value) {
    const checked = manifest(value);
    return this.serial(scope, () => this.metadata(scope, 'pending', checked.id, checked));
  }
  async json(scope, bucket, id, value) {
    if (!['catalogues', 'inventories', 'jobs'].includes(bucket) || typeof id !== 'string' || id.length > 240) throw new MaterialError('invalid_metadata');
    const auth = await this.access(scope), name = hash(id), file = path.join(auth.base, bucket, name + '.tala');
    const aad = `${auth.id}:${bucket}:${name}`;
    if (value !== undefined) {
      const bytes = Buffer.from(JSON.stringify({ id, value }));
      if (bytes.length > MAX_CHUNK) throw new MaterialError('invalid_metadata');
      await atomic(file, encrypt(auth.key, bytes, aad)); return value;
    }
    const info = await regular(file);
    if (!info) return null;
    if (info.size > MAX_CHUNK + 32) throw new MaterialError('integrity_failed');
    const parsed = JSON.parse(decrypt(auth.key, await fs.readFile(file), aad).toString());
    if (parsed.id !== id) throw new MaterialError('integrity_failed');
    return parsed.value;
  }
  async scan(scope, asset, partial = false, collect = false) {
    asset = assetDescriptor(asset);
    const auth = await this.access(scope);
    const file = path.join(auth.base, partial ? 'partial' : 'blobs', asset.sha256 + '.tala');
    if (!(await regular(file))) return { bytes: 0, valid: false, physicalBytes: 0, chunks: [] };
    const handle = await fs.open(file, 'r');
    const digest = crypto.createHash('sha256');
    let bytes = 0, position = MAGIC.length;
    const chunks = [];
    try {
      const magic = Buffer.alloc(MAGIC.length);
      if ((await handle.read(magic, 0, magic.length, 0)).bytesRead !== magic.length || !magic.equals(MAGIC)) throw new MaterialError('integrity_failed');
      while (true) {
        await this.access(scope); // account switches revoke an in-flight reader
        const size = Buffer.alloc(4);
        const count = (await handle.read(size, 0, 4, position)).bytesRead;
        if (!count) break;
        if (count !== 4) { if (partial) break; throw new MaterialError('integrity_failed'); }
        const length = size.readUInt32BE(0);
        if (length < 1 || length > MAX_CHUNK || bytes + length > asset.bytes) throw new MaterialError('integrity_failed');
        const record = Buffer.alloc(length + 32); size.copy(record);
        if ((await handle.read(record, 4, record.length - 4, position + 4)).bytesRead !== record.length - 4) {
          if (partial) break;
          throw new MaterialError('integrity_failed');
        }
        const plaintext = decrypt(auth.key, record, `${auth.id}:${asset.sha256}:${asset.bytes}:${bytes}`);
        digest.update(plaintext); if (collect) chunks.push(plaintext);
        bytes += plaintext.length; position += record.length;
      }
      const actual = digest.digest('hex');
      return { bytes, valid: bytes === asset.bytes && actual === asset.sha256, physicalBytes: position, chunks };
    } finally { await handle.close(); }
  }
  async valid(scope, asset) {
    try { return (await this.scan(scope, asset)).valid; }
    catch (e) { if (e.code === 'integrity_failed') return false; throw e; }
  }
  async download(scope, asset, source, { signal, onProgress = () => {} } = {}) {
    asset = assetDescriptor(asset);
    const flight = `${scope}:${asset.sha256}`;
    // The shared task owns cancellation; dedup consumers observe the same transfer.
    if (this.flights.has(flight)) return this.flights.get(flight);
    const transfer = this.transfer(scope, asset, source, signal, onProgress);
    this.flights.set(flight, transfer);
    try { return await transfer; } finally { this.flights.delete(flight); }
  }
  async transfer(scope, asset, source, signal, progress) {
    if (await this.valid(scope, asset)) { progress({ bytes: asset.bytes, total: asset.bytes, reused: true }); return; }
    const auth = await this.access(scope);
    await directory(path.join(auth.base, 'partial')); await directory(path.join(auth.base, 'blobs'));
    const part = path.join(auth.base, 'partial', asset.sha256 + '.tala');
    const target = path.join(auth.base, 'blobs', asset.sha256 + '.tala');
    let current;
    try { current = await this.scan(scope, asset, true); }
    catch (e) { if (e.code !== 'integrity_failed') throw e; await fs.unlink(part); current = { bytes: 0, physicalBytes: 0 }; }
    if (current.bytes === asset.bytes && !current.valid) {
      await fs.unlink(part); current = { bytes: 0, physicalBytes: 0 };
    }
    if (current.valid) {
      const handle = await fs.open(part, 'r+');
      try { await handle.truncate(current.physicalBytes); await handle.sync(); } finally { await handle.close(); }
      await this.access(scope);
      await regular(target); await fs.rename(part, target);
      await syncDirectory(path.dirname(target)); await syncDirectory(path.dirname(part));
      progress({ bytes: asset.bytes, total: asset.bytes, reused: true }); return;
    }
    const remaining = asset.bytes - current.bytes;
    const reservation = remaining + Math.ceil(remaining / TRANSFER_CHUNK) * 32 + MAGIC.length;
    const available = await this.availableBytes();
    if (available !== null && available - this.reserved < reservation) throw new MaterialError('storage_full');
    this.reserved += reservation;
    let handle;
    try {
      if (signal?.aborted) throw new MaterialError('cancelled');
      if (!(await regular(part))) await atomic(part, MAGIC);
      handle = await fs.open(part, 'r+');
      await handle.truncate(current.physicalBytes || MAGIC.length);
      let position = current.physicalBytes || MAGIC.length, received = current.bytes;
      progress({ bytes: received, total: asset.bytes, reused: false });
      // The transport must honor this exact offset and expected digest. It cannot
      // silently append a full HTTP 200 body to an interrupted range request.
      const response = await source({ offset: received, asset, signal });
      if (response.offset !== received) throw new MaterialError('range_mismatch');
      const writeChunk = async bytes => {
        if (signal?.aborted) throw new MaterialError('cancelled');
        await this.access(scope);
        const record = encrypt(auth.key, bytes, `${auth.id}:${asset.sha256}:${asset.bytes}:${received}`);
        let written = 0;
        while (written < record.length) {
          const count = (await handle.write(record, written, record.length - written, position + written)).bytesWritten;
          if (!count) throw new MaterialError('storage_unavailable');
          written += count;
        }
        position += record.length; received += bytes.length;
        progress({ bytes: received, total: asset.bytes, reused: false });
      };
      let carry = Buffer.alloc(0);
      for await (const incoming of response.chunks) {
        if (!(incoming instanceof Uint8Array) || received + carry.length + incoming.length > asset.bytes) throw new MaterialError('integrity_failed');
        // Network chunk sizes do not control disk overhead or peak working memory.
        let start = 0;
        while (start < incoming.length) {
          const count = Math.min(TRANSFER_CHUNK - carry.length, incoming.length - start);
          carry = Buffer.concat([carry, incoming.subarray(start, start + count)]);
          start += count;
          if (carry.length === TRANSFER_CHUNK) { await writeChunk(carry); carry = Buffer.alloc(0); }
        }
      }
      if (carry.length) await writeChunk(carry);
      await handle.sync(); await handle.close(); handle = null;
      if (!(await this.scan(scope, asset, true)).valid) throw new MaterialError('integrity_failed');
      await this.access(scope);
      await regular(target); await fs.rename(part, target);
      await syncDirectory(path.dirname(target)); await syncDirectory(path.dirname(part));
    } catch (e) {
      if (e.code === 'ENOSPC' || e.code === 'EDQUOT') throw new MaterialError('storage_full');
      if (['EACCES', 'EROFS', 'EIO'].includes(e.code)) throw new MaterialError('storage_unavailable');
      throw e;
    } finally {
      await handle?.sync().catch(() => {}); await handle?.close();
      this.reserved -= reservation;
    }
  }
  async commit(scope, id) {
    return this.serial(scope, async () => {
      const pending = await this.metadata(scope, 'pending', id);
      if (!pending) throw new MaterialError('no_pending_material');
      for (const asset of pending.assets) if (!(await this.valid(scope, asset))) throw new MaterialError('partial');
      await this.metadata(scope, 'materials', id, pending); // previous good pointer changes atomically
      const auth = await this.access(scope);
      await fs.unlink(path.join(auth.base, 'pending', hash(id) + '.tala'));
      return pending;
    });
  }
  async inspect(scope, id) {
    const saved = await this.metadata(scope, 'materials', id), pending = await this.metadata(scope, 'pending', id);
    if (!saved && !pending) return { state: 'online-only', saved: null, pending: null, validAssets: 0, logicalBytes: 0, partialBytes: 0 };
    const checking = pending || saved;
    let validAssets = 0, logicalBytes = 0, partialBytes = 0;
    for (const asset of checking.assets) {
      if (await this.valid(scope, asset)) { validAssets++; logicalBytes += asset.bytes; }
      else {
        try { partialBytes += (await this.scan(scope, asset, true)).bytes; }
        catch (e) { if (e.code !== 'integrity_failed') throw e; }
      }
    }
    let savedGood = !!saved;
    for (const a of saved?.assets ?? []) if (!await this.valid(scope, a)) { savedGood = false; break; }
    const state = savedGood ? (pending && pending.revision !== saved.revision ? 'update-available' : 'saved') : saved ? 'failed' : validAssets || partialBytes ? 'partial' : 'online-only';
    return { state, saved: savedGood ? saved : null, pending, validAssets, totalAssets: checking.assets.length, logicalBytes, partialBytes };
  }
  async read(scope, id, assetHash) {
    const saved = await this.metadata(scope, 'materials', id);
    const asset = saved?.assets.find(a => a.sha256 === assetHash);
    if (!asset) throw new MaterialError('access_denied');
    const result = await this.scan(scope, asset, false, true);
    if (!result.valid) throw new MaterialError('integrity_failed');
    return Buffer.concat(result.chunks);
  }
  async entries(scope) {
    const auth = await this.access(scope), found = [];
    for (const type of ['materials', 'pending']) {
      const folder = path.join(auth.base, type);
      const names = await fs.readdir(folder).catch(e => { if (e.code === 'ENOENT') return []; throw e; });
      for (const name of names) {
        if (!/^[a-f0-9]{64}\.tala$/.test(name)) continue;
        const file = path.join(folder, name), info = await regular(file);
        if (!info || info.size > MAX_CHUNK + 32) throw new MaterialError('integrity_failed');
        const raw = decrypt(auth.key, await fs.readFile(file), `${auth.id}:${type}:${name.slice(0, -5)}`);
        const value = manifest(JSON.parse(raw.toString('utf8')));
        if (hash(value.id) !== name.slice(0, -5)) throw new MaterialError('integrity_failed');
        found.push({ type, manifest: value });
      }
    }
    await this.access(scope);
    return found;
  }
  async list(scope) {
    const found = new Map();
    for (const { manifest: value } of await this.entries(scope)) found.set(value.id, value);
    return [...found.values()];
  }
  async remove(scope, id) {
    return this.serial(scope, async () => {
      if ([...this.flights.keys()].some(key => key.startsWith(scope + ':'))) throw new MaterialError('download_in_progress');
      const auth = await this.access(scope);
      for (const type of ['materials', 'pending']) {
        await fs.unlink(path.join(auth.base, type, hash(id) + '.tala')).catch(e => { if (e.code !== 'ENOENT') throw e; });
      }
      // Only an explicit removal collects unreferenced files; never time/size LRU.
      // A pending replacement must keep its previous good version alive too.
      const needed = new Set((await this.entries(scope)).flatMap(e => e.manifest.assets.map(a => a.sha256)));
      for (const type of ['blobs', 'partial']) {
        const folder = path.join(auth.base, type);
        const files = await fs.readdir(folder).catch(e => { if (e.code === 'ENOENT') return []; throw e; });
        for (const file of files) if (/^[a-f0-9]{64}\.tala$/.test(file) && !needed.has(file.slice(0, -5))) {
          await this.access(scope); await fs.unlink(path.join(folder, file));
        }
      }
    });
  }
}
module.exports = { OfflineStore, MaterialError, manifest, assetDescriptor, hash, MAX_ASSET, MAX_CHUNK, atomicPrivate: atomic };
