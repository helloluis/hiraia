'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const {AccountVault}=require('../src/offline/vault.cjs');
const {hash,OfflineStore}=require('../src/offline/store.cjs');
const {MaterialDownloads}=require('../src/offline/downloads.cjs');
const {sessionGate}=require('../src/offline/session-gate.cjs');
const {createOfflineRuntime}=require('../src/offline/runtime.cjs');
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
test('reproducer: temporary verification scope can report no pending material without deleting the private job',async t=>{
  const f=await fixture(t),vault=f.make();await vault.verify(async()=>({id:ALICE}));
  const store=new OfflineStore(path.join(f.root,'materials'),{keyForScope:s=>vault.keyForScope(s)});
  const job={state:'failed',selection:[{packId:'sci26-g5-t2-w10',language:'en'}],kinds:['slides']};
  await store.json(ALICE,'jobs','last',job);
  let release;const checking=vault.verify(()=>new Promise(r=>{release=r;}));
  while(!release)await new Promise(r=>setImmediate(r));
  assert.equal(vault.scope(),'public');
  const manager=new MaterialDownloads({store,scope:()=>vault.scope(),fetch:()=>assert.fail('No transfer requested'),validatePack:p=>p});
  await assert.rejects(manager.resumePreview(),e=>e.code==='no_pending_material');
  release({id:ALICE});assert.equal(await checking,true);
  assert.deepEqual(await store.json(ALICE,'jobs','last'),job,'private resume record was retained');
});
test('bounded verification barrier waits for the account decision before reading retained job metadata',async t=>{
  const f=await fixture(t),vault=f.make();await vault.verify(async()=>({id:ALICE}));
  const store=new OfflineStore(path.join(f.root,'materials'),{keyForScope:s=>vault.keyForScope(s)});
  await store.json(ALICE,'jobs','last',{state:'failed',bytes:65536});
  let changes=0,release;const gate=sessionGate({changed:()=>{changes++;}});
  const checking=gate.verify(()=>vault.verify(()=>new Promise(r=>{release=r;})),()=>vault.lock());
  while(!release)await new Promise(r=>setImmediate(r));
  let finished=false;
  const reading=(async()=>{await gate.wait();const result=await store.json(vault.scope(),'jobs','last');finished=true;return result;})();
  await new Promise(r=>setImmediate(r));assert.equal(finished,false);assert.equal(vault.scope(),'public');
  release({id:ALICE});assert.equal(await checking,true);
  assert.deepEqual(await reading,{state:'failed',bytes:65536});assert.equal(changes,1);
});
test('barrier timeout and logout keep delayed verification locked; no late response restores private access',async t=>{
  for(const timeout of [false,true]){
    const f=await fixture(t),vault=f.make();let release;
    const gate=sessionGate({timeoutMs:timeout?20:1000});
    const checking=gate.verify(()=>vault.verify(()=>new Promise(r=>{release=r;})),()=>vault.lock());
    while(!release)await new Promise(r=>setImmediate(r));
    if(!timeout){await vault.lock();release({id:ALICE});}
    assert.equal(await checking,false);await gate.wait();assert.equal(vault.scope(),'public');
    if(timeout){release({id:ALICE});await new Promise(r=>setImmediate(r));assert.equal(vault.scope(),'public');}
    assert.equal(await vault.keyForScope(ALICE),null);
  }
});
test('superseded verification cannot time out and relock a newer account decision',async t=>{
  const f=await fixture(t),vault=f.make();let releaseOld,changes=0;
  const gate=sessionGate({timeoutMs:40,changed:()=>{changes++;}});
  const old=gate.verify(()=>vault.verify(()=>new Promise(r=>{releaseOld=r;})),()=>vault.lock());
  while(!releaseOld)await new Promise(r=>setImmediate(r));
  const latest=gate.verify(()=>vault.verify(async()=>({id:BOB})),()=>vault.lock());
  assert.equal(await old,false);assert.equal(await latest,true);await gate.wait();
  releaseOld({id:ALICE});await new Promise(r=>setTimeout(r,60));
  assert.equal(vault.scope(),BOB);assert.equal(changes,1);
  assert.equal(await vault.keyForScope(ALICE),null);
});
test('cancellation before verification starts and throwing storage callbacks remain bounded',async()=>{
  const gate=sessionGate({timeoutMs:20,changed:()=>{throw new Error('unavailable window');}});
  const cancelled=gate.verify(()=>assert.fail('cancelled work must never start'),()=>{throw new Error('unavailable store');});
  gate.cancel();assert.equal(await cancelled,false);await gate.wait();
  const failed=gate.verify(()=>{throw new Error('unavailable OS storage');},()=>{throw new Error('unavailable store');});
  assert.equal(await failed,false);await gate.wait();
  const hanging=gate.verify(()=>new Promise(()=>{}),()=>{throw new Error('unavailable store');});
  assert.equal(await hanging,false);await gate.wait();
});
test('actual runtime holds identity/progress across a delayed account verification and revokes on logout',async t=>{
  const f=await fixture(t),origin='https://tala.hiraia.org',cookie='synthetic-session';
  f.cookie(hash(origin+'\n__Host-tala_session\n'+cookie));
  let response=async()=>({id:ALICE});const notices=[];
  const electron={app:{getPath:()=>f.root},ipcMain:{handle:()=>{}},dialog:{},BrowserWindow:{},safeStorage:{
    getSelectedStorageBackend:()=> 'test-os-protector',isAsyncEncryptionAvailable:async()=>true,
    encryptStringAsync:f.config.protect,decryptStringAsync:async bytes=>({result:f.config.unprotect(bytes)}),
  }};
  const session={cookies:{get:async()=>[{name:'__Host-tala_session',value:cookie,httpOnly:true,secure:true}]},
    protocol:{handle:()=>{}},fetch:async url=>{assert.equal(url,origin+'/api/v1/auth/me');return{ok:true,json:async()=>({user:await response()})};}};
  const runtime=createOfflineRuntime({electron,origin,session,windows:new Set([{isDestroyed:()=>false,webContents:{getURL:()=>origin,send:()=>notices.push(Date.now())}}])});
  await runtime.ready;assert.equal(await runtime.invoke('session',{event:'verified'}),true);
  const vault=new AccountVault(path.join(f.root,'offline-keys'),f.config);await vault.restore();
  const store=new OfflineStore(path.join(f.root,'offline-materials'),{keyForScope:s=>vault.keyForScope(s)});
  const job={state:'failed',bytes:65536,totalBytes:100000,savedMaterials:0,totalMaterials:1,failed:[]};await store.json(ALICE,'jobs','last',job);
  let release;response=()=>new Promise(r=>{release=r;});
  const checking=runtime.invoke('session',{event:'verified'});
  while(!release)await new Promise(r=>setImmediate(r));
  let complete=false;const reading=runtime.invoke('progress').then(value=>{complete=true;return value;});
  const identity=runtime.invoke('identity');await new Promise(r=>setImmediate(r));assert.equal(complete,false);
  const noticesBefore=notices.length;release({id:ALICE});assert.equal(await checking,true);
  assert.deepEqual(await identity,{account:true});assert.deepEqual(await reading,job);assert.ok(notices.length>noticesBefore);
  release=null;const pending=runtime.invoke('session',{event:'verified'});
  while(!release)await new Promise(r=>setImmediate(r));
  await runtime.invoke('session',{event:'lock'});release({id:ALICE});assert.equal(await pending,false);
  assert.deepEqual(await runtime.invoke('identity'),{account:false});assert.equal(await runtime.invoke('progress'),null);
});
test('logout during the initial disk lock prevents verification from starting under a newer epoch',async t=>{
  const f=await fixture(t),vault=f.make();let release,calls=0;
  vault.mutations=new Promise(r=>{release=r;});
  const checking=vault.verify(async()=>{calls++;return{id:ALICE};});
  await new Promise(r=>setImmediate(r));const logout=vault.lock();release();
  assert.equal(await checking,false);await logout;assert.equal(calls,0);assert.equal(vault.scope(),'public');
});
