/** Encrypted, account-scoped browser copies. IndexedDB persistence is requested by
 * the teacher; neither persistence nor encryption promises survival after site-data
 * removal. No response cache, cloud record, credential or arbitrary URL is stored. */
import { createIdbCache, type KvCache } from '@/data/cache';
import { OfflineHash, OfflineMaterial, OFFLINE_MAX_ASSET_BYTES } from '../../../../tala-core/src/contracts/offline';
import { MaterialError } from './shared/errors.cjs';
import type { Asset, SavedMaterial, MaterialStore } from './shared/downloads.cjs';

const CHUNK = 65536, META_LIMIT = 1024 * 1024;
const enc = new TextEncoder(), dec = new TextDecoder();
export const digest = async (bytes: Uint8Array) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes)))].map(b => b.toString(16).padStart(2,'0')).join('');
const checkedAsset = (a: Asset) => {
  if (!OfflineHash.safeParse(a.sha256).success || !Number.isSafeInteger(a.bytes) || a.bytes < 1 || a.bytes > OFFLINE_MAX_ASSET_BYTES) throw new MaterialError('invalid_asset');
  return a;
};
function checkedMaterial(m: SavedMaterial): SavedMaterial {
  if (!m || !Array.isArray(m.assets)) throw new MaterialError('invalid_manifest');
  const parsed = OfflineMaterial.parse({ ...m, assets: m.assets.map(a => checkedAsset(a).sha256) });
  return { ...parsed, assets: m.assets.map(a => ({ sha256: a.sha256, bytes: a.bytes })) };
}
function storageError(error: unknown): never {
  if (error instanceof MaterialError) throw error;
  if (error instanceof DOMException && error.name === 'QuotaExceededError') throw new MaterialError('storage_full');
  throw new MaterialError('storage_unavailable');
}
interface Cipher { iv: Uint8Array; bytes: ArrayBuffer }
export interface StreamingDigest {
  update(bytes: Uint8Array): Promise<void>;
  finish(): Promise<string>;
  close(): Promise<void>;
}
export class BrowserMaterialStore implements MaterialStore {
  readonly cache: KvCache;
  private flights = new Map<string, Promise<void>>();
  private writes = new Map<string, Promise<unknown>>();
  private reserved = 0;
  private createDigest?: () => Promise<StreamingDigest>;
  constructor(private keyForScope: (scope: string) => Promise<CryptoKey|null>, options: {
    cache?: KvCache; availableBytes?: () => Promise<number|null>; createDigest?: () => Promise<StreamingDigest>;
  } = {}) {
    this.cache = options.cache ?? createIdbCache('tala-offline-materials-v1');
    this.createDigest = options.createDigest;
    this.availableBytes = options.availableBytes ?? (async () => {
      const e = await navigator.storage?.estimate?.();
      return e?.quota == null || e.usage == null ? null : Math.max(0, e.quota - e.usage);
    });
  }
  readonly availableBytes: () => Promise<number|null>;
  async access(scope: string) {
    if (!/^(public|[a-zA-Z0-9-]{1,100})$/.test(scope)) throw new MaterialError('access_denied');
    const key = await this.keyForScope(scope);
    if (!key) throw new MaterialError('access_denied');
    return key;
  }
  private name(scope: string, bucket: string, id: string) { return `${scope}/${bucket}/${encodeURIComponent(id)}`; }
  private async readCipher(scope: string, name: string) {
    const key = await this.access(scope), stored = await this.cache.get<Cipher>(name);
    if (!stored) return null;
    try {
      if (!(stored.iv instanceof Uint8Array) || stored.iv.length !== 12 || !(stored.bytes instanceof ArrayBuffer) || stored.bytes.byteLength > META_LIMIT + 16) throw new Error();
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(stored.iv), additionalData: enc.encode(name) }, key, stored.bytes);
      await this.access(scope); return new Uint8Array(plain);
    } catch { throw new MaterialError('integrity_failed'); }
  }
  private async writeCipher(scope: string, name: string, bytes: Uint8Array) {
    const key = await this.access(scope);
    if (bytes.length > META_LIMIT) throw new MaterialError('invalid_metadata');
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encrypted = await crypto.subtle.encrypt({ name:'AES-GCM', iv, additionalData: enc.encode(name) }, key, new Uint8Array(bytes));
    await this.access(scope);
    try { await this.cache.set(name, { iv, bytes: encrypted }); } catch (e) { storageError(e); }
  }
  private async serial<T>(scope: string, fn: () => Promise<T>): Promise<T> {
    const next = (this.writes.get(scope) ?? Promise.resolve()).catch(() => {}).then(fn); this.writes.set(scope, next);
    try { return await next; } finally { if (this.writes.get(scope) === next) this.writes.delete(scope); }
  }
  async json(scope: string, bucket: string, id: string, value?: unknown): Promise<any> {
    if (!['catalogues','inventories','jobs'].includes(bucket) || id.length > 240) throw new MaterialError('invalid_metadata');
    const name = this.name(scope, bucket, id);
    if (value !== undefined) { await this.writeCipher(scope, name, enc.encode(JSON.stringify(value))); return value; }
    const bytes = await this.readCipher(scope, name);
    if (!bytes) return null;
    try { return JSON.parse(dec.decode(bytes)); } catch { throw new MaterialError('integrity_failed'); }
  }
  async metadata(scope: string, bucket: 'materials'|'pending', id: string, value?: SavedMaterial) {
    const name = this.name(scope, bucket, id);
    if (value !== undefined) { await this.writeCipher(scope, name, enc.encode(JSON.stringify(checkedMaterial(value)))); return value; }
    const bytes = await this.readCipher(scope, name);
    if (!bytes) return null;
    try { const m = checkedMaterial(JSON.parse(dec.decode(bytes))); if (m.id !== id) throw new Error(); return m; }
    catch { throw new MaterialError('integrity_failed'); }
  }
  async plan(scope: string, m: SavedMaterial) { return this.serial(scope, () => this.metadata(scope,'pending',m.id,checkedMaterial(m))); }
  async scan(scope: string, asset: Asset, partial = false, collect = false) {
    checkedAsset(asset); await this.access(scope);
    const prefix = `${scope}/chunks/${asset.sha256}/`, chunks: Uint8Array[] = [];
    const streaming = await this.createDigest?.();
    let bytes = 0;
    try {
    while (bytes < asset.bytes) {
      const chunk = await this.readCipher(scope, prefix + bytes);
      if (!chunk) break;
      if (!chunk.length || chunk.length > CHUNK || bytes + chunk.length > asset.bytes) throw new MaterialError('integrity_failed');
      if (streaming) await streaming.update(chunk);
      if (collect || !streaming) chunks.push(chunk);
      bytes += chunk.length;
      if (chunk.length < CHUNK) break;
    }
    let valid = false;
    if (bytes === asset.bytes) {
      if (streaming) valid = await streaming.finish() === asset.sha256;
      else {
        const all = new Uint8Array(bytes); let offset = 0;
        for (const c of chunks) { all.set(c, offset); offset += c.length; }
        valid = (await digest(all)) === asset.sha256;
      }
    }
    if (!partial && !(await this.cache.get(`${scope}/complete/${asset.sha256}`))) valid = false;
    return { bytes, valid, chunks: collect ? chunks : [] };
    } finally { await streaming?.close(); }
  }
  async valid(scope: string, asset: Asset) {
    try { return (await this.scan(scope,asset)).valid; }
    catch(e) { if (e instanceof MaterialError && e.code === 'integrity_failed') return false; throw e; }
  }
  async download(scope: string, asset: Asset, source: Parameters<MaterialStore['download']>[2], options: Parameters<MaterialStore['download']>[3] = {}) {
    checkedAsset(asset); const id = `${scope}:${asset.sha256}`;
    if (this.flights.has(id)) return this.flights.get(id);
    const flight = this.transfer(scope,asset,source,options); this.flights.set(id,flight);
    try { return await flight; } finally { this.flights.delete(id); }
  }
  private async transfer(scope: string, asset: Asset, source: Parameters<MaterialStore['download']>[2], {signal,onProgress = () => {}}: NonNullable<Parameters<MaterialStore['download']>[3]>) {
    if (await this.valid(scope,asset)) { onProgress({bytes:asset.bytes,total:asset.bytes,reused:true}); return; }
    const prefix = `${scope}/chunks/${asset.sha256}/`;
    let partial;
    try { partial = await this.scan(scope,asset,true); } catch(e) {
      if (!(e instanceof MaterialError) || e.code !== 'integrity_failed') throw e;
      partial = {bytes:asset.bytes, valid:false};
    }
    if (partial.bytes === asset.bytes && !partial.valid) {
      for (const key of await this.cache.keys(prefix)) await this.cache.remove(key);
      partial = {bytes:0,valid:false};
    }
    const remaining = asset.bytes - partial.bytes, reserved = remaining + Math.ceil(remaining / CHUNK) * 64;
    const available = await this.availableBytes();
    if (available !== null && available - this.reserved < reserved) throw new MaterialError('storage_full');
    this.reserved += reserved;
    try {
      let received = partial.bytes;
      onProgress({bytes:received,total:asset.bytes,reused:false});
      if (received < asset.bytes) {
        const response = await source({offset:received,signal});
        if (response.offset !== received) throw new MaterialError('range_mismatch');
        let carry = new Uint8Array(0);
        const write = async (chunk: Uint8Array) => {
          if (signal?.aborted) throw new MaterialError('cancelled');
          await this.writeCipher(scope,prefix + received,chunk); received += chunk.length;
          onProgress({bytes:received,total:asset.bytes,reused:false});
        };
        for await (const incoming of response.chunks) {
          if (!(incoming instanceof Uint8Array) || received + carry.length + incoming.length > asset.bytes) throw new MaterialError('integrity_failed');
          for (let n = 0; n < incoming.length;) {
            const count = Math.min(CHUNK-carry.length,incoming.length-n), next = new Uint8Array(carry.length+count);
            next.set(carry); next.set(incoming.subarray(n,n+count),carry.length); carry=next; n+=count;
            if (carry.length === CHUNK) { await write(carry); carry = new Uint8Array(0); }
          }
        }
        if (carry.length) await write(carry);
      }
      if (!(await this.scan(scope,asset,true)).valid) throw new MaterialError('integrity_failed');
      await this.access(scope); await this.cache.set(`${scope}/complete/${asset.sha256}`,true);
    } catch(e) { if (e instanceof MaterialError) throw e; if (e instanceof DOMException && e.name === 'QuotaExceededError') storageError(e); throw e; }
    finally { this.reserved -= reserved; }
  }
  async commit(scope: string,id: string) { return this.serial(scope,async () => {
    const m=await this.metadata(scope,'pending',id); if(!m) throw new MaterialError('no_pending_material');
    for(const a of m.assets) if(!(await this.valid(scope,a))) throw new MaterialError('partial');
    await this.metadata(scope,'materials',id,m); await this.cache.remove(this.name(scope,'pending',id)); return m;
  }); }
  async inspect(scope: string,id: string) {
    const saved=await this.metadata(scope,'materials',id),pending=await this.metadata(scope,'pending',id), checking=pending??saved;
    let validAssets=0,logicalBytes=0,partialBytes=0;
    for(const a of checking?.assets??[]) {
      if(await this.valid(scope,a)) { validAssets++;logicalBytes+=a.bytes; }
      else try { partialBytes+=(await this.scan(scope,a,true)).bytes; } catch(e) { if(!(e instanceof MaterialError)||e.code!=='integrity_failed') throw e; }
    }
    let good=!!saved;
    for(const a of saved?.assets??[])if(!await this.valid(scope,a)){good=false;break;}
    return {state:good?(pending&&pending.revision!==saved?.revision?'update-available':'saved'):saved?'failed':validAssets||partialBytes?'partial':'online-only',
      saved:good?saved:null,pending,validAssets,logicalBytes,partialBytes,totalAssets:checking?.assets.length??0};
  }
  async read(scope: string,id: string,hash: string) {
    const m=await this.metadata(scope,'materials',id),a=m?.assets.find(a=>a.sha256===hash);
    if(!a) throw new MaterialError('access_denied');
    const result=await this.scan(scope,a,false,true); if(!result.valid) throw new MaterialError('integrity_failed');
    const bytes=new Uint8Array(result.bytes);let n=0;for(const c of result.chunks){bytes.set(c,n);n+=c.length;}return bytes;
  }
  /** Bounded native export. Verify the full source before yielding; each returned
   * chunk is authenticated again and account access is rechecked on every read.
   * The native destination also checks the final size/hash before showing Save. */
  async *readChunks(scope: string,id: string,hash: string) {
    const m=await this.metadata(scope,'materials',id),a=m?.assets.find(a=>a.sha256===hash);
    if(!a)throw new MaterialError('access_denied');
    if(!await this.valid(scope,a))throw new MaterialError('integrity_failed');
    let bytes=0;
    while(bytes<a.bytes){
      const chunk=await this.readCipher(scope,`${scope}/chunks/${a.sha256}/${bytes}`);
      if(!chunk||chunk.length!==Math.min(CHUNK,a.bytes-bytes))throw new MaterialError('integrity_failed');
      bytes+=chunk.length;yield chunk;
    }
  }
  private async entries(scope: string) {
    await this.access(scope);const all:Array<{type:'materials'|'pending';manifest:SavedMaterial}>=[];
    for(const type of ['materials','pending'] as const) for(const key of await this.cache.keys(`${scope}/${type}/`)) {
      const value=await this.metadata(scope,type,decodeURIComponent(key.slice(`${scope}/${type}/`.length)));
      if(value) all.push({type,manifest:value});
    }
    return all;
  }
  async list(scope:string) { return [...new Map((await this.entries(scope)).map(e=>[e.manifest.id,e.manifest])).values()]; }
  async remove(scope:string,id:string) { return this.serial(scope,async()=>{
    if([...this.flights.keys()].some(k=>k.startsWith(scope+':'))) throw new MaterialError('download_in_progress');
    await this.access(scope);
    for(const type of ['materials','pending']) await this.cache.remove(this.name(scope,type,id));
    const needed=new Set((await this.entries(scope)).flatMap(e=>e.manifest.assets.map(a=>a.sha256)));
    for(const prefix of [`${scope}/chunks/`,`${scope}/complete/`]) for(const key of await this.cache.keys(prefix)) {
      if(!needed.has(key.slice(prefix.length).split('/')[0] ?? '')) {await this.access(scope);await this.cache.remove(key);}
    }
  }); }
}
