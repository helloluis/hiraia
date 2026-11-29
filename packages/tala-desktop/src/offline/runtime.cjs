'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {OfflineStore,MaterialError,hash}=require('./store.cjs');
const {AccountVault}=require('./vault.cjs');
const {MaterialDownloads}=require('./downloads.cjs');
const policy=require('../policy.cjs');
const PACK=/^(sci26|math26)-g(3|4|5|6|7|8|9|10)-t[1-3]-w\d{2}$/;
const KINDS=['plans','guide','slides','exercises','solutions','diagrams','templates'];
const LOCAL='tala-offline://app/';
const localUrl=value=>{try{const u=new URL(value);return u.protocol==='tala-offline:'&&u.hostname==='app'&&!u.port&&!u.username&&!u.password;}catch{return false;}};
const REMOTE_ACTIONS=new Set(['identity','catalogue','prepare','prepareFile','start','pause','resume','progress','saved','inspect','session']);
const {sessionGate}=require('./session-gate.cjs');
const senderCanInvoke=(url,origin,action)=>localUrl(url)||policy.internal(url,origin)&&REMOTE_ACTIONS.has(action);
const id=value=>{if(typeof value!=='string'||!/^pack:(sci26|math26)-g(3|4|5|6|7|8|9|10)-t[1-3]-w\d{2}:(en|fil):(plan|guide|slides|file:(plans|guide|slides|exercises|solutions|diagrams|templates))$/.test(value))throw new MaterialError('invalid_selection');return value;};
function validate(action,input){
  if(input!==undefined&&JSON.stringify(input).length>65536)throw new MaterialError('invalid_selection');
  if(['identity','start','resume','progress','saved','persist'].includes(action)){if(input!==undefined)throw new MaterialError('invalid_selection');return;}
  if(!input||typeof input!=='object'||Array.isArray(input))throw new MaterialError('invalid_selection');
  const keys=Object.keys(input),only=allowed=>{if(keys.some(k=>!allowed.includes(k)))throw new MaterialError('invalid_selection');};
  switch(action){
    case 'catalogue':only(['refresh']);if(input.refresh!==undefined&&typeof input.refresh!=='boolean')throw new MaterialError('invalid_selection');break;
    case 'prepare':only(['selection','kinds']);
      if(!Array.isArray(input.selection)||!input.selection.length||input.selection.length>300||input.selection.some(s=>!s||Object.keys(s).some(k=>!['packId','language'].includes(k))||!PACK.test(s.packId)||!['en','fil'].includes(s.language)))throw new MaterialError('invalid_selection');
      if(input.kinds!==undefined&&(!Array.isArray(input.kinds)||input.kinds.some(k=>!['plan','guide','slides'].includes(k))))throw new MaterialError('invalid_selection');break;
    case 'prepareFile':only(['packId','language','kind']);if(!PACK.test(input.packId)||!['en','fil'].includes(input.language)||!KINDS.includes(input.kind))throw new MaterialError('invalid_selection');break;
    case 'pause':only(['cancel']);if(input.cancel!==undefined&&typeof input.cancel!=='boolean')throw new MaterialError('invalid_selection');break;
    case 'inspect':case 'open':case 'remove':only(['id']);id(input.id);break;
    case 'read':only(['id','hash']);id(input.id);if(typeof input.hash!=='string'||!/^[a-f0-9]{64}$/.test(input.hash))throw new MaterialError('invalid_selection');break;
    case 'session':only(['event','userId']);if(!['lock','verified'].includes(input.event)||input.userId!==undefined&&typeof input.userId!=='string')throw new MaterialError('invalid_selection');break;
    default:throw new MaterialError('invalid_operation');
  }
}
function createOfflineRuntime({electron,origin,session,windows,openLibrary,openOnline}){
  const {app,ipcMain,safeStorage,dialog,BrowserWindow}=electron;
  // The generated contract is built from the same checked core source, with its
  // existing locked zod; the desktop package never adds a phantom dependency.
  const {OfflinePack,PackIndex,PackDetail}=require('./generated/contracts.cjs');
  const notify=value=>{for(const win of windows)if(!win.isDestroyed()&&(policy.internal(win.webContents.getURL(),origin)||localUrl(win.webContents.getURL())))win.webContents.send('tala-offline:progress',value);};
  const verification=sessionGate({changed:()=>notify(null)});
  let manager;
  const osAvailable=async()=>{
    if(process.platform==='linux'&&safeStorage.getSelectedStorageBackend()==='basic_text')throw new MaterialError('storage_unavailable');
    if(!await safeStorage.isAsyncEncryptionAvailable())throw new MaterialError('storage_unavailable');
  };
  const vault=new AccountVault(path.join(app.getPath('userData'),'offline-keys'),{
    protect:async value=>{await osAvailable();return safeStorage.encryptStringAsync(value);},
    unprotect:async bytes=>{await osAvailable();return(await safeStorage.decryptStringAsync(bytes)).result;},
    binding:async()=>{
      const cookies=(await session.cookies.get({url:origin})).filter(c=>['__Host-tala_session','tala_session'].includes(c.name)&&c.httpOnly&&c.secure&&(!c.expirationDate||c.expirationDate>Date.now()/1000));
      if(cookies.length!==1)return null;
      return hash(origin+'\n'+cookies[0].name+'\n'+cookies[0].value);
    },onLock:()=>{manager?.revoke();notify(null);},
  });
  const store=new OfflineStore(path.join(app.getPath('userData'),'offline-materials'),{keyForScope:scope=>vault.keyForScope(scope)});
  async function fetchLocal(requestPath,{signal}={}){
    if(!/^\/api\/v1\/(packs\/|auth\/me$)/.test(requestPath))throw new MaterialError('access_denied');
    const url=new URL(requestPath,origin);
    if(!policy.internal(url.href,origin)||url.hash||url.username||url.password)throw new MaterialError('access_denied');
    return session.fetch(url.href,{method:'GET',credentials:vault.scope()==='public'&&requestPath!=='/api/v1/auth/me'?'omit':'include',redirect:'error',cache:'no-store',signal,bypassCustomProtocolHandlers:true});
  }
  manager=new MaterialDownloads({store,scope:()=>vault.scope(),fetch:fetchLocal,validatePack:p=>OfflinePack.parse(p),notify});
  let restoreTimer;
  const ready=Promise.race([vault.restore(),new Promise(resolve=>{restoreTimer=setTimeout(()=>{void vault.lock().catch(()=>{});resolve();},1500);})]).finally(()=>clearTimeout(restoreTimer));
  async function summary(){
    const scope=vault.scope(),materials=[],assets=new Map(),editions=new Map();
    for(const m of await store.list(scope)){
      const s=await manager.inspect(m.id);materials.push({id:m.id,...s});
      for(const a of [...(s.saved?.assets??[]),...(s.pending?.assets??[])])assets.set(a.sha256,a);
      if(m.kind!=='file'){const edition=m.id.slice(0,m.id.lastIndexOf(':'));if(!editions.has(edition))editions.set(edition,new Set());if(s.saved)editions.get(edition).add(m.kind);}
    }
    let logicalBytes=0,partialBytes=0,files=0;
    for(const a of assets.values())if(await store.valid(scope,a)){files++;logicalBytes+=a.bytes;}else try{partialBytes+=(await store.scan(scope,a,true)).bytes;}catch(e){if(e.code!=='integrity_failed')throw e;}
    return{materials,logicalBytes,partialBytes,files,complete:[...editions.values()].filter(v=>v.size===3).length,partial:[...editions.values()].filter(v=>v.size<3).length,
      availableBytes:await store.availableBytes().catch(()=>null),storage:'device',persistence:null};
  }
  async function invoke(action,input){
    validate(action,input);
    if(action==='session'&&input.event==='lock'){verification.cancel();await vault.lock();return true;}
    await ready;
    if(action==='session'){
      const controller=new AbortController();
      return verification.verify(()=>vault.verify(async()=>{const r=await fetchLocal('/api/v1/auth/me',{signal:controller.signal});if(!r.ok)return null;return(await r.json()).user;}),
        ()=>{controller.abort();return vault.lock();});
    }
    await verification.wait();
    if(action==='identity')return{account:vault.scope()!=='public'};
    // A cookie change revokes the previous account before any read/list/export.
    await store.access(vault.scope());const scope=vault.scope();
    switch(action){
      case 'catalogue':{
        const result=[];for(const subject of ['science','mathematics']){
          let value=await store.json(scope,'catalogues',subject);
          if(!value||input.refresh){const r=await fetchLocal(`/api/v1/packs/index?subject=${subject}`);if(r.ok){value=PackIndex.parse(await r.json());if(scope!==vault.scope())throw new MaterialError('access_denied');await store.json(scope,'catalogues',subject,value);}else if(r.status!==404||subject==='science')throw new MaterialError('network_failed');}
          if(value)result.push(PackIndex.parse(value));
        }if(input.refresh)await manager.checkUpdates();return result;
      }
      case 'prepare':return manager.prepare(input.selection,input.kinds);
      case 'prepareFile':return manager.prepareFile(input.packId,input.language,input.kind);
      case 'start':return manager.start();case 'pause':await manager.pause(input.cancel);return null;
      case 'resume':return manager.resumePreview();case 'progress':return manager.progress();case 'saved':return summary();
      case 'inspect':return{id:input.id,...await manager.inspect(input.id)};
      case 'read':return new Uint8Array(await store.read(scope,input.id,input.hash));
      case 'remove':await store.remove(scope,input.id);return null;
      case 'persist':return true;
      case 'open':{
        const m=(await store.inspect(scope,input.id)).saved;if(!m||m.kind==='file')throw new MaterialError('partial');
        const inventory=OfflinePack.parse(await store.json(scope,'inventories',m.revision));
        if(!inventory.materials.some(v=>v.id===m.id&&v.document===m.document&&v.revision===m.revision))throw new MaterialError('integrity_failed');
        return {material:m,inventory,detail:PackDetail.parse(JSON.parse((await store.read(scope,m.id,m.document)).toString('utf8')))};
      }
    }
  }
  const sender=event=>{
    if(!event.senderFrame||event.senderFrame!==event.sender.mainFrame||!windowsHas(event.sender)||!policy.internal(event.senderFrame.url,origin)&&!localUrl(event.senderFrame.url))throw new MaterialError('access_denied');
  };
  const windowsHas=wc=>[...windows].some(w=>!w.isDestroyed()&&w.webContents===wc);
  const wrap=fn=>async(event,...args)=>{try{sender(event);return{ok:true,value:await fn(event,...args)};}catch(e){return{ok:false,code:e instanceof MaterialError?e.code:'storage_unavailable'};}};
  ipcMain.handle('tala-offline:invoke',wrap((event,action,input)=>{
    if(!senderCanInvoke(event.senderFrame.url,origin,action))throw new MaterialError('access_denied');
    return invoke(action,input);
  }));
  ipcMain.handle('tala-offline:export',wrap(async(event,materialId)=>{
    if(!localUrl(event.senderFrame.url))throw new MaterialError('access_denied');
    id(materialId);await ready;await verification.wait();const scope=vault.scope(),m=(await store.inspect(scope,materialId)).saved;
    if(!m||m.kind!=='file'||!/^.+\.(pdf|pptx)$/.test(m.title)||policy.filename(m.title)!==m.title)throw new MaterialError('invalid_selection');
    const bytes=await store.read(scope,m.id,m.document),owner=BrowserWindow.fromWebContents(event.sender);
    const selected=await dialog.showSaveDialog(owner,{title:'Save a separate copy',defaultPath:path.join(app.getPath('downloads'),m.title),buttonLabel:'Save a copy'});
    if(selected.canceled||!selected.filePath)return false;
    await store.access(scope);let handle;
    try{handle=await fs.open(selected.filePath,'wx',0o600);await handle.writeFile(bytes);await handle.sync();return true;}
    catch(e){if(e.code==='EEXIST')throw new MaterialError('existing_file');if(e.code==='ENOSPC')throw new MaterialError('storage_full');throw e;}
    finally{await handle?.close();}
  }));
  ipcMain.handle('tala-offline:library',wrap(async(_event,materialId)=>{
    if(materialId!==undefined){id(materialId);if(materialId.split(':').length!==4)throw new MaterialError('invalid_selection');}
    // A remote page may request that the local window opens a validated saved
    // material, but receives no content or local-window capability in return.
    openLibrary(materialId);return null;
  }));
  ipcMain.handle('tala-offline:online',wrap(async()=>{openOnline();return null;}));
  const CSP="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' blob:; connect-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
  session.protocol.handle('tala-offline',async request=>{
    const url=new URL(request.url);
    if(!localUrl(url.href)||request.method!=='GET'||url.search)return new Response('',{status:404});
    // A fixed runtime allowlist: no arbitrary file path, key, record or network proxy.
    const name=url.pathname==='/'?'index.html':url.pathname.slice(1);
    const types={'index.html':'text/html; charset=utf-8','app.js':'application/javascript','app.css':'text/css','fraunces-semibold.woff2':'font/woff2','tala-slide-sans-regular.woff2':'font/woff2','tala-slide-sans-bold.woff2':'font/woff2','tala-slide-serif-bold.woff2':'font/woff2'};
    if(!Object.hasOwn(types,name))return new Response('',{status:404});
    try{return new Response(await fs.readFile(path.join(__dirname,'generated',name)),{headers:{'Content-Type':types[name],'Content-Security-Policy':CSP,'X-Content-Type-Options':'nosniff','Cache-Control':'no-store'}});}catch{return new Response('',{status:503});}
  });
  return{ready,lock:()=>{verification.cancel();return vault.lock();},invoke,localUrl};
}
module.exports={createOfflineRuntime,validate,localUrl,senderCanInvoke,LOCAL};
