// Installed native Electron, synthetic local pack bytes, no production request.
// Real published-draft content stays in the private browser walk, never hosted CI.
const {_electron:electron}=require('playwright');
const {httpsFixture}=require('./https-fixture.cjs'),{proxyLocal}=require('./local-proxy.cjs');
const {bounded,closeElectron,captureMacDesktop,linuxHeadlessArgs}=require('./harness.cjs');
const {eventually}=require('./async-state.cjs');
const {preparePublishedCohort,packs}=require('./published-cohort.cjs');
const {createRequire}=require('node:module');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),net=require('node:net'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {spawn,execFileSync}=require('node:child_process');
const {gzipSync,gunzipSync}=require('node:zlib');
const {syntheticUpdate}=require('./synthetic-update.cjs');
const {MARKER,profileEvidence,assertOwnedProfile,failureEvidence}=require('./native-evidence.cjs');
const {installFullscreenTrace,collectFullscreenTrace,waitForNativeFullscreenEntry}=require('./fullscreen-trace.cjs');
const root=path.resolve(__dirname,'..'),web=require('../scripts/checkin.cjs').fixturePaths().web,webRequire=createRequire(path.join(web,'package.json'));
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'tala-native-offline-')),profile=path.join(temp,'profile');
const profileOwner=crypto.randomBytes(24).toString('hex'),secrets=[profileOwner];
fs.mkdirSync(profile,{mode:0o700});fs.writeFileSync(path.join(profile,MARKER),profileOwner,{flag:'wx',mode:0o600});
const output=path.join(root,'test-output',`offline-${process.platform}-${process.arch}`);fs.mkdirSync(output,{recursive:true});
const fixtureRoot=path.join(__dirname,'fixtures/offline-synthetic'),origin='https://tala.hiraia.org';
const nonce='native-offline-'+crypto.randomBytes(8).toString('hex'),sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const report={kind:'native Electron; SYNTHETIC local fixtures only',platform:process.platform,arch:process.arch,results:[],isolation:{},teardown:'pending',dialogLimits:'Save chooser is replaced with a test-owned destination; no interactive OS dialog claim.'};
let app,page,onlinePage,server,fixture,base,step='startup';const fault={hash:null,mode:'unavailable',used:false};const netlogs=[],requests=[];report.assetRequests=requests;
report.accountRequests=[];report.resumeStates=[];
const write=()=>fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));
async function check(name,fn){step=name;write();await bounded(fn(),90000,name);report.results.push({name,status:'passed'});console.log('PASS',name);write();}
async function stop(){
  if(app){(report.fullscreenTraces??=[]).push(await collectFullscreenTrace(app,bounded));write();}
  await closeElectron(app);app=null;
}
async function launch(offline=false){
  const log=path.join(temp,`net-${netlogs.length}.json`);netlogs.push(log);
  const args=[...linuxHeadlessArgs(),...fixture.args.filter(a=>!offline||!a.startsWith('--host-resolver-rules=')),
    ...(offline?['--host-resolver-rules=MAP * ~NOTFOUND']:[]),'--user-data-dir='+profile,'--log-net-log='+log];
  app=await electron.launch({chromiumSandbox:true,...(process.env.TALA_DESKTOP_EXECUTABLE?{executablePath:process.env.TALA_DESKTOP_EXECUTABLE,args}:{args:[...args,root]}),
    env:{...process.env,TALA_DESKTOP_TEST:'1',TALA_DESKTOP_TEST_ORIGIN:origin,TALA_DESKTOP_TEST_PROFILE:profile}});
  await installFullscreenTrace(app);
  report.packaged=await app.evaluate(({app})=>app.isPackaged);
  report.sourceCommit=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
  if(report.packaged){const source=await app.evaluate(({app})=>{
    const fs=process.getBuiltinModule('node:fs'),path=process.getBuiltinModule('node:path');
    return JSON.parse(fs.readFileSync(path.join(app.getAppPath(),'build-meta.json'),'utf8')).sourceCommit;
  });assert.equal(source,report.sourceCommit);}
  await app.context().addInitScript(()=>localStorage.setItem('tala.lang','en'));
  page=onlinePage=await app.firstWindow();page.setDefaultTimeout(20000);
  const userData=await app.evaluate(({app})=>app.getPath('userData'));
  const ownership=profileEvidence(temp,profile,userData,profileOwner);
  (report.profiles??=[]).push(ownership);write();assertOwnedProfile(ownership);
  if(offline){
    await page.getByRole('link',{name:/Offline materials/}).waitFor();
    await app.evaluate(({session})=>session.fromPartition('persist:tala').enableNetworkEmulation({offline:true}));
    await page.getByRole('link',{name:/Offline materials/}).click();
    await page.locator('[data-offline-counts]').waitFor();
  }
}
async function localLibrary(){
  if(page.url().startsWith('tala-offline://app/'))await page.goto('tala-offline://app/');
  else {
    await page.evaluate(()=>window.talaOffline.openLibrary());
    page=await eventually(()=>app.windows().find(w=>w.url()==='tala-offline://app/'),Boolean,'local library window');
  }
  page.setDefaultTimeout(20000);await page.locator('[data-offline-counts]').waitFor();
}
async function inventory(p){return app.evaluate(async({session},{origin,id})=>{
  const r=await session.fromPartition('persist:tala').fetch(origin+`/api/v1/packs/offline/${id}?lang=en`,{redirect:'error'});
  if(!r.ok)throw new Error('Local inventory unavailable');return r.json();
},{origin,id:p.id});}
const invoke=(action,input)=>page.evaluate(({action,input})=>window.talaOffline.invoke(action,input),{action,input});
async function resumeState(kind,phase,id){
  const evidence={kind,phase,at:Date.now()};report.resumeStates.push(evidence);write();
  try{
    evidence.identity=await invoke('identity');
    const job=await invoke('progress'),material=await invoke('inspect',{id});
    evidence.job=job?{state:job.state,bytes:job.bytes,totalBytes:job.totalBytes,failedCount:job.failed.length}:null;
    evidence.material={state:material.state,saved:!!material.saved,pending:!!material.pending,
      document:material.saved?.document??null};
    write();assert.equal(evidence.identity.account,true,'retained account must be ready before a private resume');
    assert.ok(evidence.job,'persisted interrupted job must be visible to its account');
  }catch(error){evidence.failure=failureEvidence(error,secrets);write();throw error;}
}
async function register(){
  page=onlinePage;
  const email=`native-offline.${crypto.randomUUID()}@example.com`,password=crypto.randomBytes(18).toString('base64url')+'Aa1!';
  secrets.push(email,password);
  await page.goto(origin+'/register');await page.getByRole('button',{name:'English',exact:true}).click();
  await page.locator('input[autocomplete=name]').fill('Synthetic Local Native Offline');await page.locator('input[type=email]').fill(email);await page.locator('input[type=password]').fill(password);await page.locator('button[type=submit]').click();await page.waitForURL(u=>!['/register','/sign-in'].includes(u.pathname));
  await eventually(()=>invoke('identity'),value=>!!value.account,'verified native account');
  return{email,password};
}
async function logout(){
  page=onlinePage;
  await page.goto(origin+'/settings');await page.getByRole('button',{name:'Sign out',exact:true}).first().click();await page.getByRole('dialog').getByRole('button',{name:'Sign out',exact:true}).click();await page.waitForURL(u=>u.pathname==='/sign-in');
}
async function savePack(p){
  if(p.subject==='mathematics'){
    await localLibrary();await page.getByLabel('Subject',{exact:true}).selectOption('mathematics');
    const card=page.locator(`[data-offline-edition='${p.id}:en']`);
    assert.equal(await card.locator('[data-local-state=online-only]').count(),3);
    await card.getByRole('button',{name:/^Teacher guide · Save and open/}).click();
    await page.locator('[data-offline-reader]').waitFor({timeout:45000});
  }
  page=onlinePage;await page.goto(origin+`/library/${p.id}?lang=en`);
  const remote=page;
  // TransferStatus has its own fourth "saved" badge. Inspect the three cards,
  // and await their settled states, before following the separate local window.
  const cards=remote.locator('[data-pack-local-materials] h2').locator('..');
  const evidence={pack:p.id,remoteUrl:remote.url(),materialStates:[]};
  (report.saveWindows??=[]).push(evidence);write();
  let states;
  try{
    states=await eventually(async()=>{
      evidence.materialStates=await cards.locator('[data-local-state]').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('data-local-state')));
      return evidence.materialStates;
    },states=>states.length===3&&states.every(s=>s==='saved'),'three material cards saved',{timeout:45000});
  }catch(error){
    // Compare the visible badges with current persisted-file inspections. This
    // makes a stale display distinguishable from an incomplete/failed transfer.
    evidence.persisted=await bounded(remote.evaluate(async packId=>Promise.all(['plan','guide','slides'].map(async kind=>{
      const result=await window.talaOffline.invoke('inspect',{id:`pack:${packId}:en:${kind}`});
      return {kind,state:result.state,saved:!!result.saved};
    })),p.id),3000,'failed card inspection').catch(()=>null);
    write();throw error;
  }
  assert.deepEqual(states,['saved','saved','saved']);
  evidence.allSavedBadges=await remote.locator('[data-pack-local-materials] [data-local-state=saved]').count();write();
  const target='tala-offline://app/#'+encodeURIComponent(`pack:${p.id}:en:plan`);
  page=await eventually(()=>app.windows().find(w=>w.url()===target),Boolean,'save opens the isolated local window',{timeout:45000});
  page.setDefaultTimeout(20000);await page.locator('[data-offline-reader]').waitFor();
  report.saveWindows.at(-1).readerUrl=page.url();assert.notEqual(page,remote,'saved reader must use the separate local window');
  assert.equal(await remote.locator('[data-offline-reader]').count(),0,'hosted page receives no saved reader content');
}
async function exportKind(p,kind,first){
  const box=page.locator(`[data-offline-export=${kind}]`);
  if(first){await box.getByRole('button',{name:kind==='slides'?'Download PowerPoint':'Download PDF',exact:true}).click();await box.locator('[data-local-state=saved]').waitFor();}
  const expected=JSON.parse(fs.readFileSync(path.join(fixtureRoot,'samples',`sample__${p.id}_en_manifest.json`))).files.find(f=>f.kind===kind),file=path.join(temp,`${p.id}-${expected.name}`);
  // Privileged test driver only; production app always uses the real Save dialog.
  await app.evaluate(({dialog},file)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:file});},file);
  await box.getByRole('button',{name:'Save a copy to files',exact:true}).click();
  for(let n=0;n<50&&!fs.existsSync(file);n++)await new Promise(r=>setTimeout(r,100));
  assert.equal(sha(fs.readFileSync(file)),expected.sha256);assert.equal(fs.statSync(file).size,expected.bytes);fs.unlinkSync(file);
}
(async()=>{
  report.samples=preparePublishedCohort(temp,{cohort:path.join(fixtureRoot,'cohort'),samples:path.join(fixtureRoot,'samples')});
  const listener=net.createServer();await new Promise(r=>listener.listen(0,'127.0.0.1',r));const port=listener.address().port;await new Promise(r=>listener.close(r));base=`http://127.0.0.1:${port}`;
  fixture=await httpsFixture((req,res)=>{
    const u=new URL(req.url,origin),hash=/\/assets\/([a-f0-9]{64})$/.exec(u.pathname)?.[1];
    if(req.headers.host!=='tala.hiraia.org'){res.writeHead(403);res.end();return;}
    if(u.pathname==='/api/v1/auth/me'){
      const row={phase:step,start:Date.now(),status:null,completion:'pending'};report.accountRequests.push(row);
      res.once('finish',()=>{row.end=Date.now();row.status=res.statusCode;row.completion='finished';});
      res.once('close',()=>{if(row.completion==='pending'){row.end=Date.now();row.status=res.headersSent?res.statusCode:null;row.completion='closed-before-finish';}});
    }
    if(hash){
      const request={hash,offset:Number(u.searchParams.get('offset')||0),encoding:u.searchParams.get('encoding')||'identity',
        attempt:requests.filter(r=>r.hash===hash).length+1,phase:step,status:null,completion:'pending'};
      requests.push(request);
      res.once('finish',()=>{request.status=res.statusCode;request.completion='finished';});
      res.once('close',()=>{if(request.completion==='pending'){request.status=res.headersSent?res.statusCode:null;request.completion='closed-before-finish';}});
      if(fault.hash===hash&&!fault.used){
        fault.used=true;
        if(fault.mode==='hold')return; // abort closes this request; no timer/replay
        if(fault.mode==='unavailable'){res.writeHead(503);res.end();return;}
        void(async()=>{
          const r=await fetch(base+req.url,{headers:{cookie:req.headers.cookie||''}});assert.equal(r.status,200);
          const bytes=Buffer.from(await r.arrayBuffer());
          if(u.searchParams.get('encoding')==='gzip'){
            const original=gunzipSync(bytes);assert.ok(original.length>65536);
            const prefix=gzipSync(original.subarray(0,65536));res.writeHead(200,{'Content-Type':'application/gzip','Content-Length':String(prefix.length)});res.end(prefix);
          }else {assert.ok(bytes.length>65536);res.writeHead(200,{'Content-Type':r.headers.get('content-type'),'Content-Length':String(bytes.length)});res.write(bytes.subarray(0,65536));setTimeout(()=>res.destroy(),300);}
        })().catch(()=>res.destroy());return;
      }
    }
    proxyLocal(req,res,base);
  });
  const env={...process.env};for(const k of Object.keys(env))if(/API_KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|^TALA_|^AWS_|^CLOUDFLARE_/.test(k))delete env[k];
  for(const name of ['.env','.env.local','.env.production','.env.production.local'])assert.equal(fs.existsSync(path.join(web,name)),false);
  Object.assign(env,{TALA_ENV:'local',TALA_DB_PATH:path.join(temp,'tala.sqlite'),TALA_PUBLIC_ORIGIN:origin,TALA_BUILD_ID:nonce,TALA_AUTH_AUTO_VERIFY:'1',TALA_LOG_LEVEL:'error',NEXT_TELEMETRY_DISABLED:'1',
    TALA_PACKS_LIBRARY_DIR:path.join(temp,'data/packs/science-bow-2026'),TALA_PACKS_ARTIFACTS_DIR:path.join(temp,'data/packs/artifacts'),TALA_PACKS_MATH_LIBRARY_DIR:path.join(temp,'data/packs-math/mathematics-bow-2026'),TALA_PACKS_MATH_ARTIFACTS_DIR:path.join(temp,'data/packs-math/artifacts')});
  const log=fs.openSync(path.join(temp,'server.log'),'w',0o600);server=spawn(process.execPath,[webRequire.resolve('next/dist/bin/next'),'start','--hostname','127.0.0.1','--port',String(port)],{cwd:web,env,stdio:['ignore',log,log]});fs.closeSync(log);
  await check('local nonce and zero-user DB before any registration; native OS protection available',async()=>{
    let ready=false;for(let n=0;n<60;n++){if(server.exitCode!==null)throw new Error('local server exited');try{const r=await fetch(base+'/api/v1/health',{signal:AbortSignal.timeout(1000)});if(r.ok){const h=await r.json();assert.equal(h.environment,'local');assert.ok(h.version.endsWith(nonce));ready=true;break;}await r.body?.cancel();}catch{}await new Promise(r=>setTimeout(r,500));}assert.ok(ready);
    const DB=webRequire('better-sqlite3'),db=new DB(path.join(temp,'tala.sqlite'),{readonly:true});assert.equal(db.prepare('select count(*) as n from core_users').get().n,0);db.close();report.isolation.zeroUsersBeforeRegistration=true;
    await launch();const h=await page.evaluate(()=>fetch('/api/v1/health').then(r=>r.json()));assert.equal(h.environment,'local');assert.ok(h.version.endsWith(nonce));
    report.isolation.healthNonce=true;
    report.osProtection=await app.evaluate(async({safeStorage})=>({available:await safeStorage.isAsyncEncryptionAvailable(),backend:process.platform==='linux'?safeStorage.getSelectedStorageBackend():process.platform}));
    if(!report.osProtection.available||report.osProtection.backend==='basic_text')throw new Error('OS-protected storage unavailable; backend='+report.osProtection.backend+'; stopped before registration');
  });
  const account=await register();
  for(const p of packs)await check(`${p.subject}: first save opens complete local reader and original synthetic PDF/PPTX exports`,async()=>{await savePack(p);for(const kind of ['plans','guide','slides'])await exportKind(p,kind,true);});
  await localLibrary();
  await check('native persisted totals, encryption and dependency dedup',async()=>{
    const summary=await page.evaluate(()=>window.talaOffline.invoke('saved'));assert.equal(summary.complete,2);assert.equal(summary.materials.length,12);assert.equal(summary.storage,'device');assert.ok(summary.availableBytes>0);
    report.saved={complete:summary.complete,files:summary.files,logicalBytes:summary.logicalBytes};
    const perHash=new Map();for(const r of requests)perHash.set(r.hash,(perHash.get(r.hash)||0)+1);assert.ok([...perHash.values()].every(n=>n===1));
    const files=[];function visit(dir){for(const d of fs.readdirSync(dir,{withFileTypes:true})){const f=path.join(dir,d.name);if(d.isDirectory())visit(f);else files.push(f);}}visit(path.join(profile,'offline-materials'));
    assert.ok(files.length);for(const f of files)assert.equal(fs.readFileSync(f).includes(Buffer.from('Synthetic offline')),false);report.encryptedFiles=files.length;
  });
  await stop();
  await check('cold native restart with all DNS denied before saved reader opens',async()=>{
    const before=fixture.requests.length;await launch(true);assert.ok((await page.locator('[data-offline-counts]').innerText()).includes('2 complete'));
    assert.equal(fixture.requests.length,before);report.cold={networkDisabledBeforeNavigate:true,newFixtureRequests:0};
  });
  for(const p of packs)for(const kind of ['plan','guide','slides'])await check(`${p.subject} ${kind}: cold offline read/present/export`,async()=>{
    await localLibrary();const source=JSON.parse(fs.readFileSync(path.join(temp,'data',p.base,p.library,p.id,'en/pack.json'))),title=source.title;
    const card=page.locator('[data-saved-materials] li').filter({has:page.getByRole('heading',{name:title,exact:true})}).filter({hasText:kind==='plan'?'Lesson plans':kind==='guide'?'Teacher guide':'Slides'});
    await card.getByRole('button',{name:'Open saved copy',exact:true}).click();await page.locator('[data-offline-reader]').waitFor();
    (report.readerCoverage??=[]).push({pack:p.id,...await require('./offline-reader-check.cjs').checkReader(page,page.locator('[data-offline-reader]'),source,kind,
      {beforeOrdinaryExit:()=>waitForNativeFullscreenEntry(app,page.url())})});
    const broken=await page.locator('[data-offline-reader] img').evaluateAll(images=>images.filter(i=>i.complete&&i.naturalWidth===0).length);assert.equal(broken,0);
    await exportKind(p,kind==='plan'?'plans':kind==='guide'?'guide':'slides',false);
    await page.screenshot({path:path.join(output,`${p.subject}-${kind}.png`)});
  });
  await stop();await launch();
  await check('logout/account switch locks old files; retained account can recover its own copies',async()=>{
    await logout();await localLibrary();assert.equal(await page.getByRole('button',{name:'Open saved copy',exact:true}).count(),0);
    await register();await localLibrary();assert.equal(await page.getByRole('button',{name:'Open saved copy',exact:true}).count(),0);await logout();
    await page.goto(origin+'/sign-in');await page.locator('input[type=email]').fill(account.email);await page.locator('input[type=password]').fill(account.password);await page.locator('button[type=submit]').click();await page.waitForURL(u=>u.pathname!=='/sign-in');await localLibrary();
    await eventually(()=>invoke('saved'),value=>value.complete===2,'two complete native packs');assert.equal(await page.getByRole('button',{name:'Open saved copy',exact:true}).count(),6);
  });
  report.resumes=[];
  for(const kind of ['plan','guide','slides'])await check(`${kind}: interrupted update cold-reopens last good copy and resumes only missing bytes`,async()=>{
    const p=packs[0],id=`pack:${p.id}:en:${kind}`,old=await invoke('open',{id});
    const change=syntheticUpdate(temp,p),next=await inventory(p);
    Object.assign(fault,{hash:next.materials[0].document,mode:'truncate',used:false});
    await invoke('prepare',{selection:[{packId:p.id,language:'en'}],kinds:[kind]});
    assert.equal((await invoke('start')).state,'failed');assert.ok(fault.used);
    assert.equal((await invoke('open',{id})).material.document,old.material.document);
    await resumeState(kind,'failed-before-close',id);
    await stop();await launch(true);
    assert.equal((await invoke('open',{id})).material.document,old.material.document);
    await resumeState(kind,'cold-offline',id);
    await stop();await launch();await localLibrary();
    await resumeState(kind,'online-relaunch-before-resume',id);
    const before=requests.length;await invoke('resume');assert.equal((await invoke('start')).state,'saved');
    assert.ok(requests.slice(before).some(r=>r.hash===fault.hash&&r.offset===65536));
    assert.equal((await invoke('open',{id})).detail.content.title,change.after);
    report.resumes.push({kind,offset:65536,coldOldCopyPreserved:true});
  });
  await check('native pause and cancel retain old copies; explicit resume completes the batch',async()=>{
    report.pauseCancel=[];
    for(const cancel of [false,true]){
      const p=packs[0];syntheticUpdate(temp,p);const next=await inventory(p);
      Object.assign(fault,{hash:next.materials[0].document,mode:'hold',used:false});
      await invoke('prepare',{selection:[{packId:p.id,language:'en'}]});
      await page.evaluate(()=>{window.__nativeStart=window.talaOffline.invoke('start');});
      for(let n=0;n<100&&!fault.used;n++)await new Promise(r=>setTimeout(r,50));assert.ok(fault.used);
      await invoke('pause',{cancel});const result=await page.evaluate(()=>window.__nativeStart);
      assert.equal(result.state,cancel?'cancelled':'paused');assert.equal((await invoke('saved')).complete,2);
      await invoke('resume');assert.equal((await invoke('start')).state,'saved');report.pauseCancel.push(result.state);
    }
  });
  report.storageFailures=[];
  for(const kind of ['plan','guide','slides'])await check(`${kind}: injected native storage-full/unavailable errors preserve good files`,async()=>{
    const p=packs[0],id=`pack:${p.id}:en:${kind}`,old=(await invoke('open',{id})).material.document;syntheticUpdate(temp,p);
    for(const code of ['ENOSPC','EACCES']){
      await invoke('prepare',{selection:[{packId:p.id,language:'en'}],kinds:[kind]});
      await app.evaluate(({app},code)=>{
        const fs=process.getBuiltinModule('node:fs/promises'),path=process.getBuiltinModule('node:path'),own=path.join(app.getPath('userData'),'offline-materials')+path.sep;
        global.__originalOfflineOpen=fs.open;
        fs.open=async function(file,...args){if(String(file).startsWith(own)&&args[0]==='wx')throw Object.assign(new Error('Synthetic filesystem failure'),{code});return global.__originalOfflineOpen.call(this,file,...args);};
      },code);
      let result;try{result=await invoke('start');}finally{await app.evaluate(()=>{process.getBuiltinModule('node:fs/promises').open=global.__originalOfflineOpen;delete global.__originalOfflineOpen;});}
      assert.equal(result.state,'failed');assert.ok(result.failed.some(f=>f.code===(code==='ENOSPC'?'storage_full':'storage_unavailable')));
      assert.equal((await invoke('open',{id})).material.document,old);
    }
    report.storageFailures.push({kind,errors:['ENOSPC','EACCES'],method:'privileged test driver injects filesystem errors only in its own profile; not physical disk exhaustion'});
  });
  await check('local removal preserves separate exports and cloud records',async()=>{
    const DB=webRequire('better-sqlite3'),db=new DB(path.join(temp,'tala.sqlite'),{readonly:true}),before=db.prepare('select count(*) as n from core_records').get().n;
    for(const kind of ['plan','guide','slides'])await page.evaluate(id=>window.talaOffline.invoke('remove',{id}),`pack:${packs[0].id}:en:${kind}`);
    const after=await page.evaluate(()=>window.talaOffline.invoke('saved'));assert.equal(after.complete,1);assert.ok(after.materials.some(m=>m.saved?.kind==='file'));assert.equal(db.prepare('select count(*) as n from core_records').get().n,before);db.close();
  });
  await check('renderer cannot select another path, account, host, operation or frame capability',async()=>{
    const rejected=await page.evaluate(async()=>{const bad=[['read',{id:'../../secret',hash:'a'.repeat(64)}],['prepare',{selection:[{packId:'https://other.invalid',language:'en'}]}],['read',{id:'pack:sci26-g5-t2-w10:en:plan',hash:'../secret'}],['shell',{command:'anything'}]];let n=0;for(const [action,input]of bad)try{await window.talaOffline.invoke(action,input);}catch{n++;}return n;});assert.equal(rejected,4);
    page=onlinePage;await page.goto(origin+'/download');
    const remote=await page.evaluate(async()=>{const denied=[];for(const action of ['open','read','remove','persist'])try{await window.talaOffline.invoke(action,{id:'pack:sci26-g5-t2-w10:en:plan'});}catch{denied.push(action);}try{await window.talaOffline.exportFile('pack:sci26-g5-t2-w10:en:file:guide');}catch{denied.push('export');}return denied;});
    assert.deepEqual(remote,['open','read','remove','persist','export']);report.remoteDenied=remote;
    await page.goto(origin+'/offline/');
    const local=await eventually(()=>app.windows().find(w=>w!==onlinePage&&w.url()==='tala-offline://app/'),Boolean,'hosted offline route hands off to local window');
    await local.locator('[data-offline-counts]').waitFor();assert.equal(await page.locator('[data-offline-counts]').count(),0);
  });
  await stop();
  await check('no non-loopback native Chromium connection',async()=>{
    const addresses=netlogs.flatMap(log=>JSON.parse(fs.readFileSync(log)).events.filter(e=>Array.isArray(e.params?.address_list)).flatMap(e=>e.params.address_list));assert.ok(addresses.length);assert.deepEqual(addresses.filter(a=>!/^(127\.0\.0\.1:|\[::1\]:)/.test(a)),[]);Object.assign(report.isolation,{tcpAttempts:addresses.length,nonLoopbackConnections:0,fixtureRequests:fixture.requests.length});
  });
})().catch(async e=>{
  report.failure=failureEvidence(e,secrets);report.results.push({name:step,status:'failed',error:report.failure.name+': '+report.failure.message});process.exitCode=1;
  console.error('FAIL',step,JSON.stringify(report.failure));
  report.windows=[];
  if(app)for(const [index,win]of app.windows().entries())if(!win.isClosed()){
    const ui=await bounded(win.evaluate(()=>({fullscreen:document.fullscreenElement?.tagName??null,
      dialogs:[...document.querySelectorAll('dialog')].map(d=>({open:d.open,modal:d.matches(':modal')})),
      exportButtons:[...document.querySelectorAll('[data-offline-export] button')].map(button=>{
        const r=button.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
        return {text:button.textContent,hit:hit?.tagName??null,hitInside:!!hit&&(hit===button||button.contains(hit))};
      })})),2000,'failure UI state').catch(()=>null);
    report.windows.push({index,url:win.url(),current:win===page,online:win===onlinePage,ui});
    await bounded(win.screenshot({path:path.join(output,`failure-window-${index}.png`)}),3000,'failure window screenshot').catch(()=>{});
  }
  if(page&&!page.isClosed())await bounded(page.screenshot({path:path.join(output,'failure.png')}),3000,'failure screenshot').catch(()=>{});
  captureMacDesktop(output);
})
.finally(async()=>{await stop();if(fixture)await fixture.close();if(server){server.kill();await bounded(new Promise(r=>server.exitCode!==null?r():server.once('exit',r)),5000,'local server teardown').catch(()=>{});}fs.rmSync(temp,{recursive:true,force:true});report.teardown='completed';write();fs.copyFileSync(path.join(output,'report.json'),path.join(root,'test-output',`offline-${process.platform}-${process.arch}.json`));});
