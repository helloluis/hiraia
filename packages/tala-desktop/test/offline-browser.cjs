// Actual Chromium + actual Next/server + unchanged published sample cohort.
// No route interception, production credentials, AI calls or production contact.
const {chromium}=require('playwright');
const {httpsFixture}=require('./https-fixture.cjs');
const {proxyLocal}=require('./local-proxy.cjs');
const {bounded}=require('./harness.cjs');
const {eventually}=require('./async-state.cjs');
const {spawn}=require('node:child_process');
const {createRequire}=require('node:module');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),net=require('node:net');
const crypto=require('node:crypto'),assert=require('node:assert/strict');
const {gzipSync,gunzipSync}=require('node:zlib');
const root=path.resolve(__dirname,'..'),web=path.resolve(root,'../tala-web');
const webRequire=createRequire(path.join(web,'package.json'));
const cohort=process.env.TALA_OFFLINE_COHORT||path.join(__dirname,'fixtures/offline-synthetic/cohort'),samples=process.env.TALA_OFFLINE_SAMPLES||path.join(__dirname,'fixtures/offline-synthetic/samples');
assert.ok(cohort&&samples,'Provide reviewed TALA_OFFLINE_COHORT and TALA_OFFLINE_SAMPLES directories');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'tala-offline-browser-'));
const output=path.resolve(process.env.TALA_OFFLINE_OUTPUT||path.join(root,'test-output','offline-browser'));
fs.mkdirSync(output,{recursive:true});
const nonce='offline-local-'+crypto.randomBytes(8).toString('hex');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const report={kind:'actual Chromium browser; local server; '+(process.env.TALA_OFFLINE_COHORT?'published sample copies':'SYNTHETIC test fixtures only'),platform:process.platform,
  results:[],samples:[],api:[],requestsFailed:[],pageErrors:[],isolation:{healthNonce:false,zeroUsersBeforeRegistration:false},teardown:'pending'};
const {preparePublishedCohort,packs}=require('./published-cohort.cjs');
let fixture,server,context,page,origin,base,currentCheck='prepare reviewed files';
let runtimeMode='normal';
const netlogs=[];
const fault={hash:null,mode:'truncate',used:false};
report.assetRequests=[];
function writeReport(){fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));}
async function check(name,fn){currentCheck=name;writeReport();await bounded(fn(),90000,name);report.results.push({name,status:'passed'});console.log('PASS',name);writeReport();}
async function startServer(){
  for(const name of ['.env','.env.local','.env.production','.env.production.local'])assert.equal(fs.existsSync(path.join(web,name)),false);
  const listener=net.createServer();await new Promise(r=>listener.listen(0,'127.0.0.1',r));const port=listener.address().port;await new Promise(r=>listener.close(r));
  base=`http://127.0.0.1:${port}`;
  fixture=await httpsFixture((req,res)=>{
    if(req.headers.host!==new URL(fixture.origin).host){res.writeHead(403);res.end();return;}
    const u=new URL(req.url,fixture.origin),digest=/\/assets\/([a-f0-9]{64})$/.exec(u.pathname)?.[1];
    if(runtimeMode!=='normal'&&(u.pathname==='/offline-worker'||u.pathname==='/offline'||u.pathname==='/offline/')){
      void(async()=>{
        const r=await fetch(base+req.url,{headers:{cookie:''}});let text=await r.text();
        assert.equal(r.status,200);
        if(u.pathname==='/offline-worker')text=text.replace(/const BUILD = "[^"]+";/, 'const BUILD = "'+sha(runtimeMode)+'";');
        else text+='<!-- synthetic runtime revision '+runtimeMode+' -->';
        if(runtimeMode==='kill'&&u.pathname==='/offline-worker'){
          assert.ok(text.includes('const DISABLED = false;'));text=text.replace('const DISABLED = false;', 'const DISABLED = true;');
        }
        res.writeHead(200,{'Content-Type':r.headers.get('content-type'),'Cache-Control':'no-cache'});res.end(text);
      })().catch(()=>res.destroy());return;
    }
    if(runtimeMode==='failed-update'&&u.pathname.startsWith('/_next/static/')){res.writeHead(503);res.end();return;}
    if(digest)report.assetRequests.push({hash:digest,offset:Number(u.searchParams.get('offset')||0),encoding:u.searchParams.get('encoding')||'identity'});
    if(digest&&digest===fault.hash&&!fault.used){
      fault.used=true;
      if(fault.mode==='unavailable'){res.writeHead(503);res.end();return;}
      // Deliberate one-shot loss after a real complete 64 KiB storage chunk.
      void (async()=>{
        const r=await fetch(base+req.url,{headers:{cookie:req.headers.cookie||''}}),bytes=new Uint8Array(await r.arrayBuffer());
        assert.equal(r.status,200);
        if(u.searchParams.get('encoding')==='gzip'){
          const original=gunzipSync(bytes);assert.ok(original.length>65536);
          // The transport ends after the first decoded storage chunk. The size
          // guard rejects it, keeping that encrypted partial chunk for identity resume.
          const prefix=gzipSync(original.subarray(0,65536));
          res.writeHead(200,{'Content-Type':'application/gzip','Content-Length':String(prefix.length)});res.end(prefix);
        }else{
          assert.ok(bytes.length>65536);res.writeHead(200,{'Content-Type':r.headers.get('content-type'),'Content-Length':String(bytes.length)});
          res.write(bytes.subarray(0,65536));setTimeout(()=>res.destroy(),350);
        }
      })().catch(()=>res.destroy());return;
    }
    proxyLocal(req,res,base,(url,status)=>{if(url.startsWith('/api/'))report.api.push({path:url.split('?')[0],status});});
  });origin=fixture.origin;
  const env={...process.env};
  for(const k of Object.keys(env))if(/API_KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|^TALA_|^AWS_|^CLOUDFLARE_/.test(k))delete env[k];
  Object.assign(env,{TALA_ENV:'local',TALA_DB_PATH:path.join(temp,'tala.sqlite'),TALA_PUBLIC_ORIGIN:origin,TALA_BUILD_ID:nonce,
    TALA_AUTH_AUTO_VERIFY:'1',TALA_LOG_LEVEL:'error',NEXT_TELEMETRY_DISABLED:'1',
    TALA_PACKS_LIBRARY_DIR:path.join(temp,'data/packs/science-bow-2026'),TALA_PACKS_ARTIFACTS_DIR:path.join(temp,'data/packs/artifacts'),
    TALA_PACKS_MATH_LIBRARY_DIR:path.join(temp,'data/packs-math/mathematics-bow-2026'),TALA_PACKS_MATH_ARTIFACTS_DIR:path.join(temp,'data/packs-math/artifacts')});
  const log=fs.openSync(path.join(temp,'server.log'),'w',0o600);
  server=spawn(process.execPath,[webRequire.resolve('next/dist/bin/next'),'start','--hostname','127.0.0.1','--port',String(port)],{cwd:web,env,stdio:['ignore',log,log]});fs.closeSync(log);
  for(let n=0;n<60;n++){
    assert.equal(server.exitCode,null,'Local server exited');
    try{const r=await fetch(base+'/api/v1/health',{signal:AbortSignal.timeout(1000)});if(r.ok){const h=await r.json();assert.equal(h.environment,'local');assert.ok(h.version.endsWith(nonce));return;}await r.body?.cancel();}catch{}
    await new Promise(r=>setTimeout(r,500));
  }
  throw new Error('Local server health did not pass');
}
async function launch(offline=false){
  const log=path.join(temp,`net-${netlogs.length}.json`);netlogs.push(log);
  context=await chromium.launchPersistentContext(path.join(temp,'profile'),{headless:true,chromiumSandbox:true,viewport:{width:1366,height:900},
    ...(offline&&process.env.TALA_OFFLINE_VIDEO==='1'?{recordVideo:{dir:path.join(output,'video'),size:{width:960,height:640}}}:{}),
    args:[...fixture.args,'--log-net-log='+log],acceptDownloads:true});
  await context.setOffline(offline); // before ANY saved-material navigation
  await context.addInitScript(()=>localStorage.setItem('tala.lang','en'));
  page=context.pages()[0]||await context.newPage();page.setDefaultTimeout(15000);
  page.on('pageerror',e=>report.pageErrors.push(e.message.split('\n')[0]));
  page.on('requestfailed',r=>report.requestsFailed.push({path:new URL(r.url()).pathname,error:r.failure()?.errorText}));
}
async function register(){
  const email=`offline.${crypto.randomUUID()}@example.com`,password=crypto.randomBytes(18).toString('base64url')+'Aa1!';
  await page.goto(origin+'/register');await page.getByRole('button',{name:'English',exact:true}).click();
  await page.locator('input[autocomplete=name]').fill('Synthetic Local Offline Teacher');
  await page.locator('input[type=email]').fill(email);await page.locator('input[type=password]').fill(password);
  await page.locator('button[type=submit]').click();await page.waitForURL(u=>!['/register','/sign-in'].includes(u.pathname));
  assert.equal(await page.evaluate(async()=> (await fetch('/api/v1/auth/me')).status),200);
  return {email,password};
}
async function openPack(p){
  if(p.subject==='mathematics'){
    // This shared catalogue surface is also the Android offline reader's entry.
    await settings();await page.getByLabel('Subject',{exact:true}).selectOption('mathematics');
    const card=page.locator(`[data-offline-edition='${p.id}:en']`);
    assert.equal(await card.locator('[data-local-state=online-only]').count(),3);
    await card.getByRole('button',{name:/^Teacher guide · Save and open/}).click();
    await page.locator('[data-offline-reader]').waitFor({timeout:45000});
    report.catalogueFirstActivation={platform:'actual browser, shared Android UI code only',kind:'guide',pack:p.id};
  }
  await page.goto(origin+`/library/${p.id}?lang=en`);
  await page.locator('[data-offline-reader]').waitFor({timeout:45000});
  assert.equal(await page.locator('[data-pack-local-materials] [data-local-state=saved]').count()>=3,true);
}
async function inspectReader(p,kind){
  const reader=page.locator('[data-offline-reader]');await reader.waitFor({timeout:30000});
  await reader.getByRole('button',{name:kind==='plan'?'Lesson plans':kind==='guide'?'Teacher guide':'Slides',exact:true}).click();
  const source=JSON.parse(fs.readFileSync(path.join(temp,'data',p.base,p.library,p.id,'en','pack.json')));
  assert.ok((await reader.innerText()).includes(source.title));
  await page.evaluate(async()=>{await document.fonts.ready;});
  if(kind==='slides'){
    await reader.getByRole('button',{name:'Present saved slides',exact:true}).click();
    const dialog=page.locator('dialog[open]');await dialog.waitFor();
    const first=await dialog.innerText();await page.keyboard.press('ArrowRight');
    await page.waitForFunction(first=>document.querySelector('dialog[open]')?.textContent!==first,first);
    await page.screenshot({path:path.join(output,`${p.subject}-${kind}-offline.png`)});
    await page.keyboard.press('Escape');
  }else await reader.screenshot({path:path.join(output,`${p.subject}-${kind}-offline.png`)});
  (report.readerCoverage??=[]).push({pack:p.id,...await require('./offline-reader-check.cjs').checkReader(page,reader,source,kind)});
  const broken=await reader.locator('img').evaluateAll(imgs=>imgs.filter(i=>i.complete&&i.naturalWidth===0).map(i=>i.getAttribute('src')));
  assert.deepEqual(broken,[],'Reader must not show broken saved images');
}
async function exportFile(p,kind,saveFirst){
  const box=page.locator(`[data-offline-export=${kind}]`);
  if(saveFirst){await box.getByRole('button',{name:kind==='slides'?'Download PowerPoint':'Download PDF',exact:true}).click();await box.locator('[data-local-state=saved]').waitFor({timeout:45000});}
  const [download]=await Promise.all([page.waitForEvent('download'),box.getByRole('button',{name:'Save a copy to files',exact:true}).click()]);
  const file=path.join(output,`${p.subject}-${download.suggestedFilename()}`);await download.saveAs(file);
  const m=JSON.parse(fs.readFileSync(path.join(samples,`sample__${p.id}_en_manifest.json`))),expected=m.files.find(f=>f.kind===kind),bytes=fs.readFileSync(file);
  assert.equal(bytes.length,expected.bytes);assert.equal(sha(bytes),expected.sha256);
  return {kind,bytes:bytes.length,sha256:sha(bytes)};
}
async function logout(){
  await page.goto(origin+'/settings');await page.getByRole('button',{name:'Sign out',exact:true}).first().click();
  await page.getByRole('dialog').getByRole('button',{name:'Sign out',exact:true}).click();await page.waitForURL(u=>u.pathname==='/sign-in');
}
async function login(account){
  await page.goto(origin+'/sign-in');await page.locator('input[type=email]').fill(account.email);
  await page.locator('input[type=password]').fill(account.password);await page.locator('button[type=submit]').click();
  await page.waitForURL(u=>u.pathname!=='/sign-in');
}
async function settings(){await page.goto(origin+'/offline/');await page.locator('[data-offline-counts]').waitFor();}
async function batchPreview(){
  await page.getByRole('button',{name:'Download selected packs',exact:true}).first().click();
  await page.locator('[data-batch-preview]').waitFor();
}
async function batchStart(){
  await page.locator('[data-batch-preview]').getByRole('button',{name:'Download selected packs',exact:true}).click();
  // A previous failure remains in the panel while runtime registration prepares
  // a retry. Wait for this operation, never match that stale failure message.
  await page.locator('[data-offline-materials][aria-busy=false]').waitFor({timeout:60000});
}
async function retry(){
  await page.getByRole('button',{name:'Retry missing files',exact:true}).click();await page.locator('[data-batch-preview]').waitFor();await batchStart();
}
async function inventory(p){return page.evaluate(async id=>{const r=await fetch(`/api/v1/packs/offline/${id}?lang=en`);if(!r.ok)throw new Error('fixture inventory unavailable');return r.json();},p.id);}
async function auditStored(){
  return page.evaluate(async()=>{
    const request=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
    const control=await request(indexedDB.open('tala-offline-control-v1')),db=await request(indexedDB.open('tala-offline-materials-v1'));
    try{
      const get=(database,key)=>request(database.transaction('kv').objectStore('kv').get(key));
      const scope=await get(control,'active'),key=await get(control,`key:${scope}`),enc=new TextEncoder(),dec=new TextDecoder();
      const decrypt=async name=>{const c=await get(db,name);if(!c)throw new Error('Missing stored bytes');return new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:c.iv,additionalData:enc.encode(name)},key,c.bytes));};
      const names=await request(db.transaction('kv').objectStore('kv').getAllKeys()),assets=new Map(),editions=new Map();let materials=0;
      for(const name of names.filter(n=>String(n).startsWith(`${scope}/materials/`))){
        const m=JSON.parse(dec.decode(await decrypt(name)));materials++;
        for(const a of m.assets)assets.set(a.sha256,a.bytes);
        if(m.kind!=='file'){const id=m.id.slice(0,m.id.lastIndexOf(':'));if(!editions.has(id))editions.set(id,new Set());editions.get(id).add(m.kind);}
      }
      let logicalBytes=0;
      for(const [hash,size]of assets){
        const bytes=new Uint8Array(size);let offset=0;
        while(offset<size){const chunk=await decrypt(`${scope}/chunks/${hash}/${offset}`);bytes.set(chunk,offset);offset+=chunk.length;}
        const actual=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');
        if(actual!==hash)throw new Error('Persisted file integrity mismatch');logicalBytes+=size;
      }
      return{materials,files:assets.size,logicalBytes,complete:[...editions.values()].filter(s=>s.size===3).length,hashes:[...assets.keys()]};
    }finally{control.close();db.close();}
  });
}
(async()=>{
  report.samples=preparePublishedCohort(temp,{cohort,samples});await startServer();await launch();
  await check('fail-closed local health, zero-user database and production-host negative control',async()=>{
    await page.goto(origin+'/sign-in');assert.equal(new URL(page.url()).origin,origin);
    const h=await page.evaluate(()=>fetch('/api/v1/health').then(r=>r.json()));assert.equal(h.environment,'local');assert.ok(h.version.endsWith(nonce));
    assert.ok(fixture.requests.some(r=>r.path==='/api/v1/health'));report.isolation.healthNonce=true;
    const Database=webRequire('better-sqlite3'),db=new Database(path.join(temp,'tala.sqlite'),{readonly:true});
    assert.equal(db.prepare('select count(*) as n from core_users').get().n,0);db.close();report.isolation.zeroUsersBeforeRegistration=true;
    // Chromium DNS maps this host to the fixture, whose host check denies it.
    const negative=await context.newPage();const r=await negative.goto('https://tala.hiraia.org/api/v1/health');assert.equal(r.status(),403);await negative.close();report.isolation.productionHostDeniedStatus=403;
  });
  let firstAccount;await check('actual local synthetic registration',async()=>{firstAccount=await register();});
  for(const p of packs){
    await check(`${p.subject}: cover labels this edition online-only before its first save`,async()=>{
      await page.goto(origin+`/library?grade=5&term=2&subject=${p.subject}`);
      await page.locator(`a[href='/library/${p.id}'] [data-local-state=online-only]`).first().waitFor();
    });
    await check(`${p.subject}: first activation saves and opens ${process.env.TALA_OFFLINE_COHORT?'published sample':'synthetic fixture'} material`,()=>openPack(p));
    await check(`${p.subject}: separate original PDF and PPTX saves and exports`,async()=>{
      p.exports=[];for(const kind of ['plans','guide','slides'])p.exports.push(await exportFile(p,kind,true));
    });
  }
  await check('public runtime cache contains no API, account response or material file',async()=>{
    const cache=await page.evaluate(async()=>{const a=[];for(const n of await caches.keys()){const c=await caches.open(n);for(const r of await c.keys())a.push({cache:n,path:new URL(r.url).pathname});}return a;});
    assert.ok(cache.some(v=>v.path==='/offline'));
    assert.ok(cache.every(v=>v.path==='/offline'||v.path==='/offline-worker/active'||v.path.startsWith('/offline-worker/candidate/')||v.path.startsWith('/_next/static/')));
    report.runtimeCache=cache;
  });
  await check('Settings totals reconcile with independently decrypted, hash-verified files; shared files fetched once',async()=>{
    await settings();await page.waitForFunction(()=>document.querySelector('[data-offline-counts]')?.textContent?.includes('2 complete'));
    const a=await auditStored();assert.equal(a.complete,2);assert.equal(a.materials,12);
    const label=a.logicalBytes<1048576?`${(a.logicalBytes/1024).toFixed(1)} KiB`:`${(a.logicalBytes/1048576).toFixed(1)} MiB`;
    assert.ok((await page.locator('[data-offline-counts]').innerText()).includes(label+' saved locally'));
    for(const hash of a.hashes)assert.equal(report.assetRequests.filter(r=>r.hash===hash).length,1,'one fetch per unique payload in this account');
    report.storageAudit=a;await page.screenshot({path:path.join(output,'settings-en.png'),fullPage:true});
  });
  await check('English/Filipino offline Settings fit phone, foldable and desktop viewports with labelled touch controls',async()=>{
    report.layouts=[];
    for(const width of [1366,390,344,717])for(const language of ['en','fil']){
      await page.setViewportSize({width,height:900});await page.getByRole('button',{name:language==='en'?'English':'Filipino',exact:true}).click();
      await page.getByRole('heading',{name:language==='en'?'Offline materials':'Mga materyales na magagamit offline',exact:true}).waitFor();
      const sizing=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,small:[...document.querySelectorAll('[data-offline-materials] button,[data-offline-materials] select')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&(r.height<43.5||r.width<43.5);}).map(e=>e.textContent)}));
      assert.ok(sizing.scroll<=sizing.width,`No horizontal overflow at ${width}/${language}`);assert.deepEqual(sizing.small,[]);
      await page.screenshot({path:path.join(output,`settings-${language}-${width}.png`)});report.layouts.push({width,language,noOverflow:true,minTouchPixels:44});
    }
    await page.setViewportSize({width:1366,height:900});await page.getByRole('button',{name:'English',exact:true}).click();
  });
  await context.close();context=null;
  await check('cold browser restart with networking disabled BEFORE offline entry',async()=>{
    await launch(true);const before=fixture.requests.length;await page.goto(origin+'/offline/');
    await page.locator('[data-offline-counts]').waitFor({timeout:30000});
    assert.equal(await page.evaluate(()=>navigator.onLine),false);
    assert.ok((await page.locator('[data-offline-counts]').innerText()).includes('2 complete'));
    report.cold={networkDisabledBeforeNavigate:true,newFixtureRequests:fixture.requests.length-before};
    assert.equal(report.cold.newFixtureRequests,0);
  });
  for(const p of packs)for(const kind of ['plan','guide','slides']){
    await check(`${p.subject} ${kind}: cold offline read${kind==='slides'?' and presentation':''}`,async()=>{
      if(!await page.locator('[data-offline-materials]').count()){await page.getByRole('button',{name:'Back',exact:true}).first().click();}
      const source=JSON.parse(fs.readFileSync(path.join(temp,'data',p.base,p.library,p.id,'en','pack.json')));
      const card=page.locator('[data-saved-materials] li').filter({has:page.getByRole('heading',{name:source.title,exact:true})})
        .filter({hasText:kind==='plan'?'Lesson plans':kind==='guide'?'Teacher guide':'Slides'});
      await card.getByRole('button',{name:'Open saved copy',exact:true}).click();await inspectReader(p,kind);
      await exportFile(p,kind==='plan'?'plans':kind==='guide'?'guide':'slides',false);
    });
  }
  await context.setOffline(false);
  await check('logout and account switch hide every old plan, guide, slide and export',async()=>{
    await logout();await settings();assert.equal(await page.getByRole('button',{name:'Open saved copy',exact:true}).count(),0);
    await register();await settings();assert.ok((await page.locator('[data-offline-counts]').innerText()).includes('0 complete'));
    assert.equal(await page.getByRole('button',{name:'Open saved copy',exact:true}).count(),0);
  });
  await check('interrupted shared material dependency remains partial and survives restart',async()=>{
    const p=await inventory(packs[0]);fault.hash=p.materials[0].document;fault.mode='truncate';fault.used=false;
    await page.goto(origin+`/library/${packs[0].id}?lang=en`);
    await page.locator('[data-pack-local-materials] [data-local-state=failed]').waitFor({timeout:45000});assert.equal(fault.used,true);
    // Failure notification arrives before the asynchronous persisted-file scan.
    // Wait for that measured state instead of racing its React render.
    await page.locator('[data-pack-local-materials] [data-local-state=partial]').first().waitFor();
    await context.close();context=null;await launch(false);await settings();
    await page.getByRole('button',{name:'Retry missing files',exact:true}).waitFor();
    report.interrupted={hash:fault.hash,afterColdRestart:true};
    await retry();await page.waitForFunction(()=>document.querySelector('[data-offline-counts]')?.textContent?.includes('1 complete'));
    assert.ok(report.assetRequests.some(r=>r.hash===fault.hash&&r.offset===65536),'resume must request only the missing suffix');
    report.interrupted.resumeOffset=65536;
  });
  await check('Grade and Term intersection selects exact editions; a failed batch keeps successful materials',async()=>{
    await page.getByLabel('Grade',{exact:true}).selectOption('5');await page.getByLabel('Term',{exact:true}).selectOption('2');
    await page.getByLabel('Language edition',{exact:true}).selectOption('en');await page.getByLabel('Subject',{exact:true}).selectOption('science');
    await batchPreview();assert.equal(await page.locator('[data-batch-preview] li').count(),1);
    assert.ok((await page.locator('[data-batch-preview]').innerText()).includes('Up to 0 B'));
    await page.getByLabel('Subject',{exact:true}).selectOption('');
    const p=await inventory(packs[1]);fault.hash=p.materials[0].document;fault.mode='unavailable';fault.used=false;
    await batchPreview();assert.equal(await page.locator('[data-batch-preview] li').count(),2);await batchStart();
    await page.locator('[data-local-state=failed]').waitFor({timeout:45000});assert.equal(fault.used,true);
    await page.waitForFunction(()=>document.querySelector('[data-offline-counts]')?.textContent?.includes('1 complete · 1 partial'));
    await retry();await page.waitForFunction(()=>document.querySelector('[data-offline-counts]')?.textContent?.includes('2 complete · 0 partial'));
  });
  await check('returning to the original account restores its retained copies without downloading them',async()=>{
    await logout();await login(firstAccount);const before=report.assetRequests.length;await settings();
    await page.waitForFunction(()=>document.querySelector('[data-offline-counts]')?.textContent?.includes('2 complete'));
    assert.equal(await page.getByRole('button',{name:'Open saved copy',exact:true}).count(),6);
    assert.equal(report.assetRequests.length,before);
  });
  if(!process.env.TALA_OFFLINE_COHORT)await check('synthetic source update keeps all three old readers until a checked replacement succeeds',async()=>{
    const p=packs[0],change=require('./synthetic-update.cjs').syntheticUpdate(temp,p);
    const next=await inventory(p);fault.hash=next.materials[0].document;fault.mode='unavailable';fault.used=false;
    await page.getByRole('button',{name:'Check for updates',exact:true}).click();
    await page.locator('[data-local-state=update-available]').first().waitFor();
    await page.getByLabel('Subject',{exact:true}).selectOption('science');
    await page.getByLabel('Language edition',{exact:true}).selectOption('en');
    await batchPreview();await batchStart();await page.locator('[data-local-state=failed]').first().waitFor();
    assert.ok(fault.used);
    await context.close();context=null;await launch(true);await settings();
    for(const kind of ['plan','guide','slides']){
      const card=page.locator('[data-saved-materials] li').filter({has:page.getByRole('heading',{name:change.before,exact:true})})
        .filter({hasText:kind==='plan'?'Lesson plans':kind==='guide'?'Teacher guide':'Slides'});
      await card.getByRole('button',{name:'Open saved copy',exact:true}).click();
      await page.locator('[data-offline-reader]').getByRole('heading',{name:change.before,exact:true}).waitFor();
      await settings();
    }
    await context.setOffline(false);await retry();
    await page.waitForFunction(()=>!document.querySelector('[data-local-state=update-available]'));
    assert.equal(await page.locator('[data-saved-materials]').getByRole('heading',{name:change.after,exact:true}).count(),3);
    report.sourceUpdate={...change,failedReplacementKeptOldReaders:3,checkedReplacementReaders:3,originalExportsUnchanged:true};
    // Export copies were not rewritten by the viewer update.
    const name=JSON.parse(fs.readFileSync(path.join(samples,`sample__${p.id}_en_manifest.json`))).files.find(f=>f.kind==='guide').name;
    const card=page.locator('li').filter({has:page.getByRole('heading',{name,exact:true})});
    const [download]=await Promise.all([page.waitForEvent('download'),card.getByRole('button',{name:'Save a copy to files',exact:true}).click()]);
    const target=path.join(output,'unchanged-export-after-source-update.pdf');await download.saveAs(target);
    assert.equal(sha(fs.readFileSync(target)),p.exports.find(f=>f.kind==='guide').sha256);
  });
  await check('explicit per-material removal changes only this device and preserves separately saved exports',async()=>{
    const Database=webRequire('better-sqlite3'),db=new Database(path.join(temp,'tala.sqlite'),{readonly:true});
    const before=db.prepare('select count(*) as n from core_records').get().n;
    const source=JSON.parse(fs.readFileSync(path.join(temp,'data/packs-math/mathematics-bow-2026',packs[1].id,'en/pack.json')));
    for(let n=0;n<3;n++){
      const cards=page.locator('[data-saved-materials] li').filter({has:page.getByRole('heading',{name:source.title,exact:true})});
      await cards.first().getByRole('button',{name:'Remove from this device',exact:true}).click();
      await page.waitForFunction(({title,n})=>[...document.querySelectorAll('[data-saved-materials] li h3')].filter(h=>h.textContent===title).length===2-n,{title:source.title,n});
    }
    assert.equal(db.prepare('select count(*) as n from core_records').get().n,before);db.close();
    await page.waitForFunction(()=>document.querySelector('[data-offline-counts]')?.textContent?.includes('1 complete'));
    const name=JSON.parse(fs.readFileSync(path.join(samples,`sample__${packs[1].id}_en_manifest.json`))).files.find(f=>f.kind==='guide').name;
    const card=page.locator('li').filter({has:page.getByRole('heading',{name,exact:true})});
    const [download]=await Promise.all([page.waitForEvent('download'),card.getByRole('button',{name:'Save a copy to files',exact:true}).click()]);await download.saveAs(path.join(output,'retained-guide-after-reader-removal.pdf'));
    report.removal={cloudRecordsUnchanged:true,retainedExport:true,remainingComplete:1};
  });
  await check('simulated storage-full estimate and IndexedDB quota error preserve old copies in the real browser UI',async()=>{
    // Attempts 4/5 retained the measured CDP override: it reported active/1024 B
    // while Chromium still allowed writes and estimated 10 GiB. Do not call that
    // native storage-full evidence. Inject the two actual application inputs.
    await page.evaluate(()=>Object.defineProperty(navigator.storage,'estimate',{configurable:true,value:async()=>({quota:1024,usage:1024})}));
    try{
      report.quota=await page.evaluate(()=>navigator.storage.estimate());
      await page.getByLabel('Language edition',{exact:true}).selectOption('en');await page.getByLabel('Subject',{exact:true}).selectOption('mathematics');
      await page.getByRole('button',{name:'Download selected packs',exact:true}).first().click();
      await page.locator('[data-batch-preview]').waitFor();await batchStart();
      await page.getByText('Not enough storage. Free some space, then retry. Your saved materials are kept.',{exact:true}).waitFor();
      assert.ok((await page.locator('[data-offline-counts]').innerText()).includes('1 complete'));
    }finally{await page.evaluate(()=>delete navigator.storage.estimate);}
    await page.evaluate(()=>{window.__originalPut=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(value,key){if(String(key).includes('/chunks/'))throw new DOMException('Synthetic disk full','QuotaExceededError');return window.__originalPut.call(this,value,key);};});
    try{
      await retry();await page.getByText('Not enough storage. Free some space, then retry. Your saved materials are kept.',{exact:true}).waitFor();
      assert.ok((await page.locator('[data-offline-counts]').innerText()).includes('1 complete'));
    }finally{await page.evaluate(()=>{IDBObjectStore.prototype.put=window.__originalPut;delete window.__originalPut;});}
    report.storageFailure={method:'simulated storage estimate and IndexedDB QuotaExceededError in actual Chromium',nativeDiskFull:false,oldCopiesRetained:true};
  });
  await check('actual worker upgrade failure preserves last good runtime; kill switch clears runtime only',async()=>{
    const cacheState=()=>page.evaluate(async()=>{
      const control=await caches.open('tala-offline-control'),pointer=await control.match(location.origin+'/offline-worker/active');
      return {pointer:await pointer?.text(),names:await caches.keys()};
    });
    const before=await cacheState(),stored=await auditStored();runtimeMode='failed-update';
    report.workerLifecycle={before};
    await page.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration('/offline/');await r.update();await new Promise(resolve=>{const w=r.installing;if(!w){resolve();return;}w.addEventListener('statechange',()=>{if(w.state==='redundant')resolve();});});});
    report.workerLifecycle.afterFailed=await cacheState();writeReport();
    assert.equal(report.workerLifecycle.afterFailed.pointer,before.pointer);
    runtimeMode='successful-update';
    await page.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration('/offline/');await r.update();await new Promise(resolve=>{const w=r.installing||r.waiting;if(!w){resolve();return;}w.addEventListener('statechange',()=>{if(w.state==='activated')resolve();});});});
    report.workerLifecycle.afterSuccess=await cacheState();writeReport();
    assert.notEqual(report.workerLifecycle.afterSuccess.pointer,before.pointer);
    await context.setOffline(true);await settings();assert.ok(await page.locator('[data-offline-counts]').count());await context.setOffline(false);
    runtimeMode='kill';
    await page.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration('/offline/');await r.update();});
    await eventually(()=>page.evaluate(async()=>!!(await navigator.serviceWorker.getRegistration('/offline/'))),registered=>!registered,'disabled worker unregisters');
    report.workerLifecycle.afterKill=await cacheState();writeReport();
    assert.ok(report.workerLifecycle.afterKill.names.every(n=>!n.startsWith('tala-offline-runtime-')), 'kill switch must remove every runtime cache');
    assert.deepEqual(await auditStored(),stored);
    Object.assign(report.workerLifecycle,{failedUpdatePreservedPointer:true,successfulUpdateOfflineReload:true,killUnregistered:true,materialFilesUnchanged:true});
    runtimeMode='normal';
  });
  await check('unavailable browser storage is labelled without a blank reader page',async()=>{
    await context.addInitScript(()=>{Object.defineProperty(IDBFactory.prototype,'open',{value(){throw new DOMException('Synthetic unavailable storage','SecurityError');}});});
    await page.goto(origin+'/offline/');await page.getByRole('heading',{name:'Offline materials',exact:true}).waitFor();
    await page.getByText('Local storage is unavailable. Check available space, then restart the app or browser and try again.',{exact:true}).waitFor();
  });
  await context.close();context=null;
  await check('all actual Chromium TCP connections are loopback only',async()=>{
    const addresses=netlogs.flatMap(file=>{const log=JSON.parse(fs.readFileSync(file));return log.events.filter(e=>e.type===log.constants.logEventTypes.TCP_CONNECT_ATTEMPT&&e.params?.address).map(e=>e.params.address);});
    assert.ok(addresses.length>0);assert.deepEqual(addresses.filter(a=>!/^(127\.0\.0\.1:|\[::1\]:)/.test(a)),[]);
    Object.assign(report.isolation,{tcpAttempts:addresses.length,nonLoopbackConnections:0,fixtureRequests:fixture.requests.length});
  });
})().catch(async e=>{
  const message=e.name+': '+e.message.split('\n')[0];console.error(message);console.error('Check:',currentCheck);
  report.results.push({name:currentCheck,status:'failed',error:message});process.exitCode=1;
  if(page&&!page.isClosed()){
    await page.screenshot({path:path.join(output,'failure.png'),timeout:5000}).catch(()=>{});
    // Synthetic local page only; password values are never serialized.
    report.lastPageText=(await page.locator('body').innerText().catch(()=>'' )).slice(-6000);
  }
}).finally(async()=>{
  if(context)await context.close().catch(()=>{});
  if(fixture)await fixture.close();
  if(server){server.kill();await bounded(new Promise(r=>server.exitCode!==null?r():server.once('exit',r)),5000,'server teardown').catch(()=>{});}
  fs.rmSync(temp,{recursive:true,force:true});report.teardown='completed';writeReport();
});
