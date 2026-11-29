import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { IDBFactory } from 'fake-indexeddb';
import { createIdbCache } from '@/data/cache';
import { BrowserMaterialStore, digest, type StreamingDigest } from './browser-store';
import type { SavedMaterial } from './shared/downloads.cjs';

async function fixture(createDigest?: () => Promise<StreamingDigest>) {
  const factory=new IDBFactory(), key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  let active='alice',space=10000000;
  const cache=createIdbCache('fixture',factory),config={cache,availableBytes:async()=>space,createDigest};
  const make=()=>new BrowserMaterialStore(async scope=>scope===active?key:null,config);
  return {store:make(),cold:make,cache,account:(id:string)=>{active=id;},space:(bytes:number)=>{space=bytes;}};
}
async function material(kind: 'plan'|'guide'|'slides', bytes:Uint8Array,id=kind):Promise<SavedMaterial> {
  const sha=await digest(bytes);return {schema:1,id,kind,language:'en',title:'Synthetic browser fixture',revision:sha,document:sha,assets:[{sha256:sha,bytes:bytes.length}]};
}
const src=(bytes:Uint8Array,seen:number[]=[])=>async({offset}:{offset:number})=>{seen.push(offset);return{offset,chunks:[bytes.slice(offset)]};};
for(const kind of ['plan','guide','slides'] as const) test(`${kind}: new IDB client opens verified saved bytes without network, switch locks, removal is local`,async()=>{
  const f=await fixture(),bytes=new TextEncoder().encode(`${kind}: searchable π and Filipino text`),m=await material(kind,bytes);
  await f.store.plan('alice',m);await f.store.download('alice',m.assets[0]!,src(bytes));await f.store.commit('alice',m.id);
  const cold=f.cold();assert.deepEqual(await cold.read('alice',m.id,m.document),bytes);
  assert.equal((await cold.inspect('alice',m.id)).state,'saved');
  const encrypted=await f.cache.get<{bytes:ArrayBuffer}>(`alice/chunks/${m.document}/0`);
  assert.ok(encrypted);assert.equal(Buffer.from(encrypted.bytes).includes(Buffer.from(bytes)),false);
  f.account('bob');await assert.rejects(cold.read('alice',m.id,m.document),/access_denied/);assert.deepEqual(await cold.list('bob'),[]);
  f.account('alice');await cold.remove('alice',m.id);assert.equal((await f.cold().inspect('alice',m.id)).state,'online-only');
});
test('interrupted browser transfer resumes verified chunks after a fresh store; hash failures never commit',async()=>{
  const f=await fixture(),bytes=crypto.getRandomValues(new Uint8Array(60000));
  const long=new Uint8Array(150000);long.set(bytes);long.set(bytes,60000);
  const m=await material('slides',long);await f.store.plan('alice',m);
  await assert.rejects(f.store.download('alice',m.assets[0]!,async({offset})=>({offset,chunks:(async function*(){yield long.slice(0,80000);throw new Error('network_off');})()})),/network_off/);
  assert.equal((await f.cold().inspect('alice',m.id)).partialBytes,65536);
  const seen:number[]=[];await f.cold().download('alice',m.assets[0]!,src(long,seen));assert.deepEqual(seen,[65536]);
  await f.cold().commit('alice',m.id);assert.deepEqual(await f.cold().read('alice',m.id,m.document),long);
  const corrupt=new Uint8Array(long);corrupt[0]=(corrupt[0]??0)^1;
  const next=await material('plan',long);await f.store.plan('alice',next);
  // Removing the last reference to a file lets the test exercise a new bad transfer.
  await f.store.remove('alice',m.id);await f.store.remove('alice',next.id);await f.store.plan('alice',next);
  await assert.rejects(f.store.download('alice',next.assets[0]!,src(corrupt)),/integrity_failed/);
  await assert.rejects(f.store.commit('alice',next.id),/partial/);
});
test('browser quota and failed update preserve the last good copy and deduplicated file references',async()=>{
  const f=await fixture(),bytes=new TextEncoder().encode('old good'),m=await material('guide',bytes);
  await f.store.plan('alice',m);await f.store.download('alice',m.assets[0]!,src(bytes));await f.store.commit('alice',m.id);
  const nextBytes=new TextEncoder().encode('replacement'),next=await material('guide',nextBytes);
  await f.store.plan('alice',next);f.space(0);
  await assert.rejects(f.store.download('alice',next.assets[0]!,async()=>assert.fail('no network on quota failure')),/storage_full/);
  assert.equal((await f.store.inspect('alice',m.id)).state,'update-available');assert.deepEqual(await f.store.read('alice',m.id,m.document),bytes);
  await f.store.remove('alice','unrelated');assert.deepEqual(await f.store.read('alice',m.id,m.document),bytes);
  f.space(100000);await f.store.download('alice',next.assets[0]!,src(nextBytes));await f.store.commit('alice',next.id);
  assert.deepEqual(await f.cold().read('alice',next.id,next.document),nextBytes);
});
test('native streaming digest and export use at most 64 KiB chunks; account revocation stops the reader',async()=>{
  let maximum=0,opened=0,closed=0;
  const f=await fixture(async()=>{
    opened++;const hash=createHash('sha256');
    return {update:async bytes=>{maximum=Math.max(maximum,bytes.length);hash.update(bytes);},
      finish:async()=>hash.digest('hex'),close:async()=>{closed++;}};
  });
  const bytes=new Uint8Array(2*1024*1024+31);for(let n=0;n<bytes.length;n++)bytes[n]=n%251;
  const m=await material('guide',bytes);
  await f.store.plan('alice',m);await f.store.download('alice',m.assets[0]!,src(bytes));await f.store.commit('alice',m.id);
  const scanned=await f.store.scan('alice',m.assets[0]!);assert.equal(scanned.valid,true);assert.deepEqual(scanned.chunks,[]);
  const output=createHash('sha256');let size=0;
  for await(const part of f.cold().readChunks('alice',m.id,m.document)){assert.ok(part.length<=65536);output.update(part);size+=part.length;}
  assert.equal(size,bytes.length);assert.equal(output.digest('hex'),m.document);assert.equal(maximum,65536);assert.equal(closed,opened);
  const interrupted=f.store.readChunks('alice',m.id,m.document);assert.equal((await interrupted.next()).done,false);
  f.account('bob');await assert.rejects(interrupted.next(),/access_denied/);
  f.account('alice');assert.equal((await f.cold().inspect('alice',m.id)).state,'saved');
});
