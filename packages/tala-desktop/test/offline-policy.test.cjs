'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {validate,localUrl,senderCanInvoke}=require('../src/offline/runtime.cjs');
test('offline IPC rejects arbitrary URLs, accounts, paths, unknown commands and malformed selections',()=>{
  const invalid=[['read',{id:'../../private',hash:'a'.repeat(64)}],['read',{id:'pack:sci26-g5-t2-w10:en:plan',hash:'a'.repeat(64),account:'other'}],['prepare',{selection:[{packId:'https://other.invalid',language:'en'}]}],['prepareFile',{packId:'sci26-g5-t2-w10',language:'en',kind:'exe'}],['remove',{id:'pack:sci26-g5-t2-w10:en:plan',path:'/etc/passwd'}],['fetch',{url:'https://example.com'}],['identity',{account:'bob'}],['start',{url:'https://example.com'}]];
  for(const [action,value] of invalid)assert.throws(()=>validate(action,value));
  assert.doesNotThrow(()=>validate('prepare',{selection:[{packId:'sci26-g5-t2-w10',language:'en'}]}));
  for(const url of ['file:///etc/passwd','tala-offline://evil/','tala-offline://app@evil/','https://app/','tala-offline://app:123/'])assert.equal(localUrl(url),false,url);
  assert.equal(localUrl('tala-offline://app/'),true);
});
test('remote frames can save/status-check but only local frames can read, open or remove saved files',()=>{
  const origin='https://tala.hiraia.org';
  for(const action of ['identity','catalogue','prepare','prepareFile','start','pause','resume','progress','saved','inspect','session'])assert.equal(senderCanInvoke(origin+'/library',origin,action),true,action);
  for(const action of ['open','read','remove','persist','exec','fetch'])assert.equal(senderCanInvoke(origin+'/library',origin,action),false,action);
  for(const action of ['open','read','remove','persist'])assert.equal(senderCanInvoke('tala-offline://app/',origin,action),true,action);
  for(const url of ['https://tala.hiraia.org.evil.invalid/','https://tala.hiraia.org@evil.invalid/','file:///secret','tala-offline://evil/'])for(const action of ['saved','read','open','session'])assert.equal(senderCanInvoke(url,origin,action),false,url+action);
});
test('sandbox preload denies remote file actions before IPC, but local preload retains them',async()=>{
  const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
  const source=fs.readFileSync(path.join(__dirname,'../src/offline/preload.cjs'),'utf8');
  for(const local of [false,true]){
    let api;const sent=[];
    const electron={
      contextBridge:{exposeInMainWorld:(name,value)=>{if(name==='talaOffline')api=value;}},
      ipcRenderer:{on(){},invoke:async(...args)=>{if(args[0]==='tala-presentation:state')return{revision:0,preferDialog:false};sent.push(args);return{ok:true,value:null};}},
    };
    vm.runInNewContext(source,{process:{isMainFrame:true,platform:'linux'},location:local?{protocol:'tala-offline:',hostname:'app',origin:'null'}:{protocol:'https:',hostname:'tala.hiraia.org',origin:'https://tala.hiraia.org'},require:()=>electron});
    for(const action of ['read','open','remove','persist']){
      if(local)await api.invoke(action,{});else await assert.rejects(api.invoke(action,{}),/invalid_operation/);
    }
    if(local)await api.exportFile('saved');else await assert.rejects(api.exportFile('saved'),/access_denied/);
    assert.equal(sent.length,local?5:0);
    await api.openLibrary('pack:sci26-g5-t2-w10:en:plan');assert.equal(sent.at(-1)[0],'tala-offline:library');
  }
});
test('main IPC independently rejects remote file capabilities and child/unowned frames',async t=>{
  const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{createRequire}=require('node:module');
  const file=path.resolve(__dirname,'../src/offline/runtime.cjs'),localRequire=createRequire(file),mod={exports:{}};
  // Contracts are irrelevant to these permission checks; no generated build or
  // unchecked schema data is used. All other modules are the actual runtime.
  const parse={parse:value=>value};
  vm.runInNewContext('(function(require,module,exports){'+fs.readFileSync(file,'utf8')+'\n})', {URL,Uint8Array,Buffer,setTimeout,clearTimeout})(name=>name==='./generated/contracts.cjs'?{OfflinePack:parse,PackIndex:parse,PackDetail:parse}:localRequire(name),mod,mod.exports);
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'tala-ipc-boundary-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const handlers=new Map(),origin='https://tala.hiraia.org',opened=[];
  const wc={mainFrame:{url:origin+'/library'},getURL(){return this.mainFrame.url;},send(){}};
  const win={webContents:wc,isDestroyed:()=>false};
  const runtime=mod.exports.createOfflineRuntime({origin,windows:new Set([win]),openLibrary:id=>opened.push(id),openOnline(){},
    electron:{app:{getPath:()=>root},ipcMain:{handle:(name,fn)=>handlers.set(name,fn)},safeStorage:{},dialog:{},BrowserWindow:{}},
    session:{cookies:{get:async()=>[]},protocol:{handle(){}}}});
  await runtime.ready;
  const event={sender:wc,senderFrame:wc.mainFrame},id='pack:sci26-g5-t2-w10:en:plan';
  for(const action of ['open','read','remove','persist'])assert.equal((await handlers.get('tala-offline:invoke')(event,action,{id})).code,'access_denied');
  assert.equal((await handlers.get('tala-offline:export')(event,id)).code,'access_denied');
  assert.equal((await handlers.get('tala-offline:invoke')(event,'identity')).value.account,false);
  assert.equal((await handlers.get('tala-offline:library')(event,id)).value,null);assert.deepEqual(opened,[id]);
  assert.equal((await handlers.get('tala-offline:library')(event,'https://evil.invalid')).code,'invalid_selection');
  assert.equal((await handlers.get('tala-offline:library')(event,id.replace(':plan',':file:guide'))).code,'invalid_selection');
  for(const forged of [{sender:wc,senderFrame:{url:origin+'/library'}},{sender:{mainFrame:wc.mainFrame},senderFrame:wc.mainFrame}])assert.equal((await handlers.get('tala-offline:invoke')(forged,'identity')).code,'access_denied');
  wc.mainFrame.url='tala-offline://app/';
  assert.equal((await handlers.get('tala-offline:invoke')(event,'read',{id:'invalid'})).code,'invalid_selection','local call reaches input validation');
  assert.equal((await handlers.get('tala-offline:export')(event,'invalid')).code,'invalid_selection');
});
