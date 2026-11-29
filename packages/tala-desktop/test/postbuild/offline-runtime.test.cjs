'use strict';
// Runs after the real reader/contracts build, before any installer packaging.
// It must fail if contracts are missing; no substitute validator or skip.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {AccountVault}=require('../../src/offline/vault.cjs');
const {hash,OfflineStore}=require('../../src/offline/store.cjs');
const {createOfflineRuntime}=require('../../src/offline/runtime.cjs');
const {fixture}=require('../vault-fixture.cjs');
const ALICE='00000000-0000-4000-8000-000000000001';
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
