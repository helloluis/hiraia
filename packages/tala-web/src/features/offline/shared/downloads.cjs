'use strict';
// Trusted main-process orchestration. UI supplies pack IDs/kinds, never a URL,
// account scope, destination path, command or unvalidated material manifest.
const { MaterialError } = require('./errors.cjs');
const {gzipAvailable,decodeGzip}=require('./transfer.cjs');
const PACK = /^(sci26|math26)-g(3|4|5|6|7|8|9|10)-t[1-3]-w\d{2}$/;
const KINDS = ['plan', 'guide', 'slides'];
const failure = e => ['ENOSPC','EDQUOT'].includes(e?.code) ? 'storage_full' : ['EACCES','EROFS','EIO'].includes(e?.code) ? 'storage_unavailable' :
  ['storage_full', 'storage_unavailable', 'integrity_failed', 'range_mismatch', 'access_denied', 'cancelled'].includes(e?.code) ? e.code : 'network_failed';

class MaterialDownloads {
  constructor({ store, scope, fetch, validatePack, notify = () => {} }) {
    this.store = store; this.scope = scope; this.fetch = fetch; this.validatePack = validatePack; this.notify = notify;
    this.preview = null; this.job = null;
  }
  current(scope) { try { return this.scope() === scope; } catch { return false; } }
  busy() { return !!this.job?.running; }
  async inventory(packId, language) {
    if (!PACK.test(packId) || !['en', 'fil'].includes(language)) throw new MaterialError('invalid_selection');
    const scope = this.scope();
    const response = await this.fetch(`/api/v1/packs/offline/${packId}?lang=${language}`);
    if (!response.ok) throw new MaterialError('network_failed');
    const pack = this.validatePack(await response.json());
    if (pack.packId !== packId || pack.language !== language || this.scope() !== scope) throw new MaterialError('access_denied');
    if (pack.access === 'account' && scope === 'public') throw new MaterialError('access_denied');
    await this.store.json(scope, 'inventories', `${packId}:${language}`, pack);
    // Old material pointers resolve their own inventory, even while an update
    // has a newer set of resources. Never make the last good copy depend on it.
    for (const revision of new Set(pack.materials.map(m => m.revision))) await this.store.json(scope, 'inventories', revision, pack);
    return pack;
  }
  async prepare(selection, kinds = KINDS) {
    if (this.busy()) throw new MaterialError('download_in_progress');
    if (!Array.isArray(selection) || !selection.length || selection.length > 300 || !kinds.length || kinds.some(k => !KINDS.includes(k))) throw new MaterialError('invalid_selection');
    const scope = this.scope(), packs = [], selected = new Set();
    for (const item of selection) {
      const id = `${item.packId}:${item.language}`;
      if (!selected.has(id)) { packs.push(await this.inventory(item.packId, item.language)); selected.add(id); }
    }
    const assets = new Map(), materials = new Map();
    for (const pack of packs) for (const m of pack.materials) if (kinds.includes(m.kind)) {
      const files = m.assets.map(h => pack.assets.find(a => a.sha256 === h));
      if (files.some(a => !a)) throw new MaterialError('invalid_manifest');
      materials.set(m.id, { ...m, assets: files.map(a => ({ sha256: a.sha256, bytes: a.bytes })) });
      for (const a of files) {
        if (assets.has(a.sha256) && assets.get(a.sha256).bytes !== a.bytes) throw new MaterialError('invalid_manifest');
        assets.set(a.sha256, a);
      }
    }
    let remainingBytes = 0;
    for (const a of assets.values()) if (!(await this.store.valid(scope, a))) {
      let partial = 0;
      try { partial = (await this.store.scan(scope, a, true)).bytes; } catch (e) { if (e.code !== 'integrity_failed') throw e; }
      remainingBytes += a.bytes - partial;
    }
    if (this.scope() !== scope) throw new MaterialError('access_denied');
    this.preview = { scope, selection, kinds, materials: [...materials.values()], assets: [...assets.values()] };
    return { selection: packs.map(p => ({ packId:p.packId, language:p.language, title:p.title ?? p.materials[0].title })), languageEditions: packs.length, materials: materials.size, uniqueFiles: assets.size,
      logicalBytes: [...assets.values()].reduce((n, a) => n + a.bytes, 0), remainingBytes };
  }
  async start() {
    if (this.busy()) throw new MaterialError('download_in_progress');
    const plan = this.preview;
    if (!plan || plan.scope !== this.scope()) throw new MaterialError('no_preview');
    this.preview = null;
    const job = this.job = { state: 'downloading', running: true, controller: new AbortController(), plan, bytes: new Map(), failed: [], saved: new Set() };
    const markFailure = (error, asset = null) => {
      job.failed.push({ asset, code: failure(error) });
      job.state = 'failed'; job.controller.abort();
    };
    let next = 0;
    const task = async () => {
      while (next < plan.assets.length && job.state === 'downloading') {
        const asset = plan.assets[next++];
        try {
          await this.store.download(plan.scope, asset, async ({ offset, signal }) => {
            if (this.scope() !== plan.scope) throw new MaterialError('access_denied');
            const gzip=gzipAvailable(asset,offset);
            const response = await this.fetch(asset.path + (offset ? `&offset=${offset}` : '') + (gzip?'&encoding=gzip':''), { signal });
            if (!response.ok || !response.body) throw new MaterialError('network_failed');
            // Dedicated endpoint's offset is in logical bytes; integrity is checked
            // on the completed file, never inferred from a successful HTTP status.
            if(gzip&&(response.headers?.get('content-type')?.split(';')[0].trim()!=='application/gzip'||response.headers?.get('content-encoding')))throw new MaterialError('integrity_failed');
            return { offset, chunks:gzip?decodeGzip(response.body,asset.bytes):response.body };
          }, { signal: job.controller.signal, onProgress: p => { job.bytes.set(asset.sha256, p.bytes); this.emit(job); } });
          for (const m of plan.materials) if (!job.saved.has(m.id)) {
            // A pack can contain hundreds of images. Do not fan out hundreds of
            // storage/hash bridge calls on Android while two transfers run.
            let ready = true;
            for (const a of m.assets) if (!await this.store.valid(plan.scope, a)) { ready = false; break; }
            if (ready && !job.saved.has(m.id)) {
              // Mark before awaiting the serialized commit, to avoid two workers
              // attempting to consume the same pending pointer.
              job.saved.add(m.id);
              try { await this.store.commit(plan.scope, m.id); } catch (error) { job.saved.delete(m.id); throw error; }
            }
          }
        } catch (e) {
          if (job.state !== 'downloading') break;
          // No automatic retries. Stop further network work on the first failure;
          // previously completed files/materials remain available.
          markFailure(e, asset.sha256);
        }
      }
    };
    try {
      for (const m of plan.materials) await this.store.plan(plan.scope, m);
      await this.persist(job);
      await Promise.all([task(), task()]); // fixed, bounded concurrency
      if (job.state === 'downloading') {
        if (job.saved.size !== plan.materials.length) throw new MaterialError('integrity_failed');
        job.state = 'saved';
      }
    } catch (e) { markFailure(e); }
    finally {
      try { await this.persist(job); } catch (e) { markFailure(e); }
      job.running = false; this.emit(job);
    }
    return this.snapshot(job);
  }
  async prepareFile(packId, language, kind) {
    if (this.busy()) throw new MaterialError('download_in_progress');
    const pack = await this.inventory(packId, language), file = pack.exports.find(f => f.kind === kind);
    const asset = pack.assets.find(a => a.sha256 === file?.asset);
    if (!file || !asset || asset.role !== 'export') throw new MaterialError('invalid_selection');
    const scope = this.scope(), material = { schema: 1, id: `pack:${packId}:${language}:file:${kind}`, kind: 'file', language,
      title: file.filename, revision: asset.sha256, document: asset.sha256, assets: [{ sha256: asset.sha256, bytes: asset.bytes }] };
    this.preview = { scope, selection: [{ packId, language }], kinds: [], fileKind: kind, materials: [material], assets: [asset] };
    const good = await this.store.valid(scope, asset);
    let partial = 0;
    if (!good) try { partial = (await this.store.scan(scope, asset, true)).bytes; } catch (e) { if (e.code !== 'integrity_failed') throw e; }
    return { selection:[{packId,language,title:file.filename}], languageEditions: 1, materials: 1, uniqueFiles: 1, logicalBytes: asset.bytes, remainingBytes: good ? 0 : asset.bytes - partial };
  }
  snapshot(job = this.job) {
    if (!job) return null;
    return { state: job.state, bytes: [...job.bytes.values()].reduce((n, b) => n + b, 0),
      totalBytes: job.plan.assets.reduce((n, a) => n + a.bytes, 0), savedMaterials: job.saved.size,
      totalMaterials: job.plan.materials.length, failed: job.failed };
  }
  async progress() {
    if(this.job && this.current(this.job.plan.scope)) return this.snapshot();
    const old=await this.store.json(this.scope(),'jobs','last');
    if(!old) return null;
    if(!['downloading','saved','failed','paused','cancelled'].includes(old.state) ||
      !['bytes','totalBytes','savedMaterials','totalMaterials'].every(k=>Number.isSafeInteger(old[k])&&old[k]>=0) ||
      !Array.isArray(old.failed)) throw new MaterialError('integrity_failed');
    // A crashed/closed process cannot still be downloading. Resume is explicit.
    return {state:old.state==='downloading'?'paused':old.state,bytes:old.bytes,totalBytes:old.totalBytes,
      savedMaterials:old.savedMaterials,totalMaterials:old.totalMaterials,failed:old.failed};
  }
  async inspect(id) {
    const scope=this.scope(),status=await this.store.inspect(scope,id);
    const match=/^pack:([^:]+):(en|fil):(plan|guide|slides)$/.exec(id);
    if(status.saved&&match){
      const latest=await this.store.json(scope,'inventories',`${match[1]}:${match[2]}`);
      const next=latest?.materials.find(m=>m.id===id);
      if(next&&next.revision!==status.saved.revision)status.state='update-available';
    }
    return status;
  }
  async checkUpdates() {
    const scope=this.scope(),seen=new Set();
    for(const m of await this.store.list(scope)){
      const match=/^pack:([^:]+):(en|fil):(plan|guide|slides)$/.exec(m.id);
      if(!match||seen.has(`${match[1]}:${match[2]}`))continue;
      seen.add(`${match[1]}:${match[2]}`);await this.inventory(match[1],match[2]);
    }
  }
  emit(job) { if (this.current(job.plan.scope)) this.notify(this.snapshot(job)); }
  async persist(job) {
    if (!this.current(job.plan.scope)) return;
    await this.store.json(job.plan.scope, 'jobs', 'last', { ...this.snapshot(job), selection: job.plan.selection, kinds: job.plan.kinds, fileKind: job.plan.fileKind });
  }
  async pause(cancel = false) {
    if (!this.job || this.job.state !== 'downloading') return;
    this.job.state = cancel ? 'cancelled' : 'paused'; this.job.controller.abort();
    await this.persist(this.job); this.emit(this.job);
  }
  revoke() { if (this.job) { this.job.state = 'paused'; this.job.controller.abort(); } this.preview = null; }
  async resumePreview() {
    const old = await this.store.json(this.scope(), 'jobs', 'last');
    if (!old) throw new MaterialError('no_pending_material');
    if (old.fileKind) return this.prepareFile(old.selection[0].packId, old.selection[0].language, old.fileKind);
    return this.prepare(old.selection, old.kinds);
  }
}
module.exports = { MaterialDownloads };
