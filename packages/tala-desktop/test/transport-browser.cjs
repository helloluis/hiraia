// Bounded local benchmark of the actual production streaming decoder in Chromium.
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {gzipSync,gunzipSync}=require('node:zlib'),{createHash}=require('node:crypto');
const dir=process.env.TALA_OFFLINE_MEASURE_OUTPUT;assert.ok(dir,'Existing measured archive directory required');
const sha=b=>createHash('sha256').update(b).digest('hex');
const measurements=JSON.parse(fs.readFileSync(path.join(dir,'transport.json')));
const selected=process.env.TALA_OFFLINE_MEASURE_MODE==='json';
const files=new Map(),cases=measurements.measurements.flatMap(row=>{
  const bytes=fs.readFileSync(path.join(dir,row.archive)),decoded=gunzipSync(bytes);assert.equal(sha(bytes),row.sha256);
  if(selected){
    const found=[];let offset=0;
    while(offset<decoded.length){
      const n=decoded.readUInt32BE(offset);offset+=4;assert.ok(n>0&&offset+n<=decoded.length);
      const payload=decoded.subarray(offset,offset+n);offset+=n;
      if(payload[0]!==123)continue;
      const value=JSON.parse(payload.toString());assert.ok(value.content?.packId===row.packId);
      const file='/'+row.packId+'-document.gzip',compressed=gzipSync(payload,{level:9});files.set(file,compressed);
      found.push({path:file,encodedBytes:compressed.length,decodedBytes:n,sha256:sha(payload)});
    }
    assert.equal(found.length,1);return found;
  }
  files.set('/'+row.archive,bytes);return[{path:'/'+row.archive,encodedBytes:bytes.length,decodedBytes:decoded.length,sha256:sha(decoded)}];
});
const base=gzipSync(Buffer.from('checked '.repeat(1000))),bad=Buffer.from(base);bad[bad.length-8]^=1;
const negatives=[['overflow',gzipSync(Buffer.alloc(8*1024*1024)),1024],['truncated',base.subarray(0,-1),8000],['crc',bad,8000],['trailing',Buffer.concat([base,Buffer.from('x')]),8000],['extra-member',Buffer.concat([base,gzipSync('second')]),8000],['empty-member',Buffer.concat([base,gzipSync('')]),8000]];
for(const [name,bytes]of negatives)files.set('/'+name+'.gzip',bytes);
const connections=[];
const server=http.createServer((req,res)=>{
  connections.push(req.socket.remoteAddress);
  if(req.url==='/'){res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Local decoder test</title>');return;}
  const bytes=files.get(req.url);if(!bytes){res.writeHead(404);res.end();return;}
  res.writeHead(200,{'Content-Type':'application/gzip','Content-Length':bytes.length,'Cache-Control':'no-store'});res.end(bytes);
});
let browser,timer;
(async()=>{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin=`http://127.0.0.1:${server.address().port}`;
  browser=await chromium.launch({headless:true,chromiumSandbox:true,args:['--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--disable-background-networking','--enable-precise-memory-info']});
  const page=await browser.newPage();await page.goto(origin);
  const system=await browser.newBrowserCDPSession();const processInfo=await system.send('SystemInfo.getProcessInfo');
  let peakRssKiB=0;
  const rss=()=>{const total=processInfo.processInfo.reduce((n,p)=>{try{return n+Number(/^VmRSS:\s+(\d+)/m.exec(fs.readFileSync(`/proc/${p.id}/status`,'utf8'))?.[1]||0);}catch{return n;}},0);peakRssKiB=Math.max(peakRssKiB,total);return total;};
  const baselineRssKiB=rss();timer=setInterval(rss,10);
  const result=await page.evaluate(async({cases,negatives,errors,transfer})=>{
    const load=(source,require)=>{const module={exports:{}};new Function('module','require',source)(module,require);return module.exports;};
    const errorModule=load(errors,()=>{throw new Error('Unexpected dependency');});
    const {decodeGzip}=load(transfer,name=>{if(name!=='./errors.cjs')throw new Error('Unexpected dependency');return errorModule;});
    const rows=[];let peakJsHeapBytes=performance.memory?.usedJSHeapSize??null;
    for(const item of cases){
      const times=[];
      for(let n=0;n<5;n++){
        const response=await fetch(item.path,{cache:'no-store'}),start=performance.now(),bytes=new Uint8Array(item.decodedBytes);let offset=0;
        for await(const c of decodeGzip(response.body,item.decodedBytes)){bytes.set(c,offset);offset+=c.length;if(performance.memory)peakJsHeapBytes=Math.max(peakJsHeapBytes||0,performance.memory.usedJSHeapSize);}
        times.push(performance.now()-start);
        const actual=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');
        if(actual!==item.sha256)throw new Error('Decoded content mismatch');
      }
      rows.push({...item,iterations:5,decodeMs:times,medianDecodeMs:[...times].sort((a,b)=>a-b)[2],integrity:true});
    }
    const rejected=[];
    for(const [name,size]of negatives){
      const r=await fetch('/'+name+'.gzip');let yielded=0,error;
      try{for await(const c of decodeGzip(r.body,size))yielded+=c.length;}catch(e){error=e.code;}
      if(error!=='integrity_failed'||yielded>size)throw new Error('Bad compressed stream accepted: '+name);
      rejected.push({name,error,yieldedBytes:yielded,declaredBytes:size});
    }
    return{rows,rejected,peakJsHeapBytes};
  },{cases,negatives:negatives.map(([name,,size])=>[name,size]),errors:fs.readFileSync(path.join(__dirname,'../../tala-web/src/features/offline/shared/errors.cjs'),'utf8'),transfer:fs.readFileSync(path.join(__dirname,'../../tala-web/src/features/offline/shared/transfer.cjs'),'utf8')});
  clearInterval(timer);rss();assert.ok(connections.every(a=>a==='127.0.0.1'));
  const report={browser:browser.version(),platform:process.platform,scope:selected?'Selected per-file JSON gzip, two original published samples':'Whole-pack comparison frames',...result,baselineRssKiB,peakRssKiB,
    memoryMethod:'10 ms sampling of aggregate RSS for this Chromium process tree; shared pages may be counted more than once. JS heap is a separate browser-reported metric.',
    limits:'Browser benchmark only; not Android or native desktop evidence. Whole-pack comparison frames are measurement inputs; selected product transport is per-file JSON gzip.',loopbackOnly:true};
  fs.writeFileSync(path.join(dir,selected?'transport-browser-json.json':'transport-browser.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
})().catch(e=>{console.error(e.message);process.exitCode=1;}).finally(async()=>{clearInterval(timer);if(browser)await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));});
