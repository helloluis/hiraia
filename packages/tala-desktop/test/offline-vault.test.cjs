'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const {AccountVault}=require('../src/offline/vault.cjs');
const {hash}=require('../src/offline/store.cjs');
const ALICE='00000000-0000-4000-8000-000000000001',BOB='00000000-0000-4000-8000-000000000002';
async function fixture(t){
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'tala-vault-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  // A test OS protector, never shipped or confused with native Keychain/DPAPI evidence.
  const key=crypto.randomBytes(32);let cookie=hash('synthetic-cookie-A');
  const config={binding:async()=>cookie,protect:s=>{
    const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',key,iv);
    return Buffer.concat([iv,c.update(s),c.final(),c.getAuthTag()]);
  },unprotect:b=>{const c=crypto.createDecipheriv('aes-256-gcm',key,b.subarray(0,12));c.setAuthTag(b.subarray(-16));return Buffer.concat([c.update(b.subarray(12,-16)),c.final()]).toString();}};
  return {root,config,make:()=>new AccountVault(root,config),cookie:v=>{cookie=v;}};
}
test('native key boundary cold-restores only the matching session; switch/logout retain but lock old keys',async t=>{
  const f=await fixture(t),a=f.make();await a.restore();assert.equal(a.scope(),'public');
  assert.equal(await a.verify(async()=>({id:ALICE})),true);const key=await a.keyForScope(ALICE);
  const cold=f.make();await cold.restore();assert.equal(cold.scope(),ALICE);assert.deepEqual(await cold.keyForScope(ALICE),key);
  f.cookie(hash('synthetic-cookie-B'));assert.equal(await cold.keyForScope(ALICE),null);assert.equal(cold.scope(),'public');
  assert.equal(await cold.verify(async()=>({id:BOB})),true);assert.equal(await cold.keyForScope(ALICE),null);
  const b=await cold.keyForScope(BOB);assert.notDeepEqual(b,key);await cold.lock();
  const after=f.make();await after.restore();assert.equal(after.scope(),'public');
  await after.verify(async()=>({id:ALICE}));assert.deepEqual(await after.keyForScope(ALICE),key,'returning account retains its key');
});
test('late auth response cannot unlock after logout, unavailable OS protection never saves a plaintext key',async t=>{
  const f=await fixture(t),a=f.make();let finish;
  const verify=a.verify(()=>new Promise(r=>{finish=r;}));
  while(!finish)await new Promise(r=>setImmediate(r));await a.lock();finish({id:ALICE});assert.equal(await verify,false);assert.equal(a.scope(),'public');
  const unsupported=new AccountVault(path.join(f.root,'unavailable'),{...f.config,protect:()=>{throw new Error('OS unavailable');}});
  await assert.rejects(unsupported.keyForScope('public'),/storage_unavailable/);
  assert.deepEqual(await fs.readdir(f.root),[]);
});
test('logout serializes after a delayed protected-pointer write and cannot cold-restore it',async t=>{
  const f=await fixture(t);let release,started;
  const entered=new Promise(r=>{started=r;});
  const a=new AccountVault(f.root,{...f.config,protect:async value=>{
    started();await new Promise(r=>{release=r;});return f.config.protect(value);
  }});
  const verifying=a.verify(async()=>({id:ALICE}));await entered;
  const locking=a.lock();assert.equal(a.scope(),'public','lock revokes before slow disk work completes');
  release();assert.equal(await verifying,false);await locking;
  const cold=f.make();await cold.restore();assert.equal(cold.scope(),'public');
  await assert.rejects(fs.stat(path.join(f.root,'active.tala')),e=>e.code==='ENOENT');
});
