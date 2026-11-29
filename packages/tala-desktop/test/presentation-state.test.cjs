'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { createPresentationState, CHANNEL } = require('../src/presentation-state.cjs');
const preload = fs.readFileSync(path.join(__dirname,'../src/offline/preload.cjs'),'utf8');
function fixture({ platform='darwin', native=false, simple=false, url='https://tala.hiraia.org/week' }={}) {
  let handler;
  const windows=new Set(), state={native,simple,destroyed:false,url,mutations:0}, sent=[];
  const wc=Object.assign(new EventEmitter(),{getURL:()=>state.url,send:(channel,value)=>sent.push({channel,value})});
  wc.mainFrame={url};
  const win=Object.assign(new EventEmitter(),{webContents:wc,isDestroyed:()=>state.destroyed,isFullScreen:()=>state.native,isSimpleFullScreen:()=>state.simple,
    setFullScreen:()=>state.mutations++,setSimpleFullScreen:()=>state.mutations++});
  windows.add(win);
  const trusted=url=>url.startsWith('https://tala.hiraia.org/')||url==='tala-offline://app/';
  createPresentationState({ipcMain:{handle:(channel,fn)=>{assert.equal(channel,CHANNEL);handler=fn;}},windows,trusted,platform}).attach(win);
  const sender={sender:wc,senderFrame:wc.mainFrame};
  return {state,sent,wc,win,windows,sender,query:(event=sender,...args)=>handler(event,...args)};
}
test('normal Mac window, teacher-native entry and leave publish fresh cached decisions',()=>{
  const f=fixture(); assert.deepEqual(f.query(),{revision:0,preferDialog:false});
  f.state.native=true;f.win.emit('enter-full-screen');assert.deepEqual(f.query(),{revision:1,preferDialog:true});
  f.state.native=false;f.win.emit('leave-full-screen');assert.deepEqual(f.query(),{revision:2,preferDialog:false});
  assert.equal(f.state.mutations,0);
});
test('simple fullscreen remains the HTML path',()=>{
  const f=fixture();f.state.simple=true;f.win.emit('enter-html-full-screen');
  assert.equal(f.query().preferDialog,false);
  f.state.simple=false;f.win.emit('leave-html-full-screen');assert.equal(f.query().preferDialog,false);
});
test('teacher native leaving remains dialog-only until the native leave event completes',()=>{
  const f=fixture({native:true});f.state.native=false;
  f.win.emit('resize');f.win.emit('focus');assert.equal(f.query().preferDialog,true);
  f.win.emit('leave-full-screen');assert.equal(f.query().preferDialog,false);
});
test('HTML-initiated native fullscreen does not masquerade as teacher ownership',()=>{
  const f=fixture();f.state.native=true;f.win.emit('enter-html-full-screen');f.win.emit('enter-full-screen');
  assert.equal(f.query().preferDialog,false);
  f.win.emit('leave-html-full-screen');assert.equal(f.query().preferDialog,false,'trailing native leave still belongs to HTML');
  f.state.native=false;f.win.emit('leave-full-screen');assert.equal(f.query().preferDialog,false);
  f.state.native=true;f.win.emit('enter-full-screen');assert.equal(f.query().preferDialog,true,'subsequent teacher entry is distinct');
});
test('pre-existing teacher-native ownership survives an HTML event and document navigation',()=>{
  const f=fixture({native:true});assert.equal(f.query().preferDialog,true);
  f.win.emit('enter-html-full-screen');assert.equal(f.query().preferDialog,true);
  f.win.emit('leave-html-full-screen');f.wc.emit('did-navigate');assert.equal(f.query().preferDialog,true);
  f.state.native=false;f.win.emit('leave-full-screen');assert.equal(f.query().preferDialog,false);
});
test('non-Mac platforms never select this fallback',()=>{
  for(const platform of ['linux','win32']){const f=fixture({platform,native:true});assert.equal(f.query().preferDialog,false);f.win.emit('enter-html-full-screen');assert.equal(f.query().preferDialog,false);}
});
test('snapshot requires a trusted registered live main frame and no input',()=>{
  const f=fixture();assert.equal(f.query(f.sender,'set'),null);
  assert.equal(f.query({sender:f.wc,senderFrame:{url:f.state.url}}),null);
  assert.equal(f.query({sender:f.wc,senderFrame:null}),null);
  f.wc.mainFrame.url='https://other.test/';assert.equal(f.query(),null);
  f.wc.mainFrame.url=f.state.url;f.windows.delete(f.win);assert.equal(f.query(),null);
  f.windows.add(f.win);f.state.destroyed=true;assert.equal(f.query(),null);
  const local=fixture({url:'tala-offline://app/',native:true});assert.equal(local.query().preferDialog,true);
});
test('foreign pages receive no publication, and closed windows lose registration',()=>{
  const f=fixture({url:'https://other.test/'});assert.equal(f.sent.length,0);assert.equal(f.query(),null);
  const g=fixture();g.win.emit('closed');assert.equal(g.query(),null);assert.equal(g.state.mutations,0);
});
async function preloadFixture({platform='darwin',main=true,origin='https://tala.hiraia.org',protocol='https:',hostname='tala.hiraia.org'}={}){
  const exposed={},listeners={},calls=[];let resolve;
  const pending=new Promise(r=>resolve=r);
  const ipcRenderer={on:(channel,fn)=>listeners[channel]=fn,removeListener(){},invoke:(...args)=>{calls.push(args);return pending;}};
  vm.runInNewContext(preload,{require:name=>{assert.equal(name,'electron');return {contextBridge:{exposeInMainWorld:(name,value)=>exposed[name]=value},ipcRenderer};},
    process:{platform,isMainFrame:main},location:{origin,protocol,hostname},Object,Set,Error,Number});
  return {exposed,calls,update:value=>listeners[CHANNEL]?.({},value),resolve:async value=>{resolve(value);await Promise.resolve();}};
}
test('preload reads synchronously, never waits during start, and ignores stale/malformed snapshots',async()=>{
  const f=await preloadFixture();assert.equal(f.exposed.talaPresentation.preferDialog(),true,'unknown Mac state uses visible dialog');
  assert.equal(Object.isFrozen(f.exposed.talaPresentation),true);assert.deepEqual(Object.keys(f.exposed.talaPresentation),['preferDialog']);
  assert.equal(f.calls.length,1);
  f.update({revision:2,preferDialog:false});await f.resolve({revision:1,preferDialog:true});assert.equal(f.exposed.talaPresentation.preferDialog(),false);
  for(const value of [null,{}, {revision:-1,preferDialog:true},{revision:3,preferDialog:'yes'},{revision:1,preferDialog:true}])f.update(value);
  assert.equal(f.exposed.talaPresentation.preferDialog(),false);
  f.update({revision:3,preferDialog:true});assert.equal(f.exposed.talaPresentation.preferDialog(),true);
  for(let i=0;i<5;i++)f.exposed.talaPresentation.preferDialog();assert.equal(f.calls.length,1,'only preload initialization invokes IPC');
});
test('presentation bridge is absent on foreign pages and subframes, available on local reader',async()=>{
  assert.equal((await preloadFixture({main:false})).exposed.talaPresentation,undefined);
  for(const origin of ['https://evil.test','http://tala.hiraia.org','https://tala.hiraia.org.evil.test'])assert.equal((await preloadFixture({origin})).exposed.talaPresentation,undefined);
  assert.equal(typeof(await preloadFixture({origin:'null',protocol:'tala-offline:',hostname:'app'})).exposed.talaPresentation.preferDialog,'function');
  assert.equal((await preloadFixture({platform:'linux'})).exposed.talaPresentation.preferDialog(),false);
});
