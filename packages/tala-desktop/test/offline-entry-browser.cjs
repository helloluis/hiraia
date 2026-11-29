// Component routing only, in Chromium with a simulated IPC bridge. This does
// not claim native encryption/storage, installer or custom-scheme evidence.
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const assert=require('node:assert/strict');
const {eventually}=require('./async-state.cjs');
const root=path.resolve(__dirname,'../src/offline/generated');
(async()=>{
  const requests=[];
  const server=http.createServer((req,res)=>{
    requests.push(req.url);
    const name=req.url==='/'?'index.html':req.url.slice(1);
    const types={'index.html':'text/html','app.js':'application/javascript','app.css':'text/css','fraunces-semibold.woff2':'font/woff2','tala-slide-sans-regular.woff2':'font/woff2','tala-slide-sans-bold.woff2':'font/woff2','tala-slide-serif-bold.woff2':'font/woff2'};
    if(!Object.hasOwn(types,name)){res.writeHead(404);res.end();return;}
    res.writeHead(200,{'Content-Type':types[name],'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; connect-src 'none'"});res.end(fs.readFileSync(path.join(root,name)));
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser,page;const errors=[];
  try{
    browser=await chromium.launch({headless:true,chromiumSandbox:true,args:['--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--disable-background-networking']});
    page=await browser.newPage();page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(()=>{
      localStorage.setItem('tala.lang','en');window.__routingCalls=[];
      window.talaOffline={subscribe:()=>()=>{},openLibrary:async()=>{throw new Error('local reader must not hand off again');},invoke:async(action,input)=>{
        window.__routingCalls.push({action,input});
        if(action==='progress')return null;
        if(action==='catalogue')return [];
        if(action==='saved')return{materials:[],logicalBytes:0,partialBytes:0,files:0,complete:0,partial:0,availableBytes:null,storage:'device',persistence:null};
        if(action==='open')throw new Error('access_denied');
        throw new Error('unexpected operation '+action);
      }};
    });
    const first='pack:sci26-g5-t2-w10:en:plan',second='pack:math26-g5-t2-w10:en:guide';
    await page.goto(`http://127.0.0.1:${server.address().port}/#${encodeURIComponent(first)}`);
    await eventually(()=>page.evaluate(()=>window.__routingCalls.filter(c=>c.action==='open').map(c=>c.input.id)),ids=>ids.includes(first),'initial requested saved reader');
    await page.evaluate(id=>{location.hash=encodeURIComponent(id);},second);
    await eventually(()=>page.evaluate(()=>window.__routingCalls.filter(c=>c.action==='open').map(c=>c.input.id)),ids=>ids.includes(second),'same-document material switch');
    await page.evaluate(()=>{location.hash=encodeURIComponent('file:///private');});
    await page.locator('[data-offline-counts]').waitFor();
    const opened=await page.evaluate(()=>window.__routingCalls.filter(c=>c.action==='open').map(c=>c.input.id));
    assert.deepEqual(opened,[first,second]);assert.ok(requests.every(p=>!p.startsWith('/api/')));
    console.log(JSON.stringify({kind:'Chromium component routing with simulated IPC; not native storage',passed:3,checks:['initial saved id','same-document id switch','invalid id returns local library'],opened,apiRequests:0}));
  }catch(e){console.error(JSON.stringify({errors,requests,ui:await page?.locator('body').innerText().catch(()=>''),calls:await page?.evaluate(()=>window.__routingCalls).catch(()=>null)}));throw e;}
  finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
