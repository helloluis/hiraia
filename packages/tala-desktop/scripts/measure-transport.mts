/** Read-only published samples, copied into a temporary fixture. No production scan.
 * Transport archives are measurements, not a claim that a manifest is local content. */
import {mkdtempSync,rmSync,writeFileSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import {performance} from 'node:perf_hooks';
import assert from 'node:assert/strict';
import {preparePublishedCohort,packs} from '../test/published-cohort.cjs';
import {createPackLibrary} from '../../tala-server/src/modules/packs/library';
import {offlinePack} from '../../tala-server/src/modules/packs/offline';
import type {Ctx} from '../../tala-server/src/kernel/types';
const {TALA_OFFLINE_COHORT:cohort,TALA_OFFLINE_SAMPLES:samples,TALA_OFFLINE_MEASURE_OUTPUT:output}=process.env;
assert.ok(cohort&&samples&&output,'Explicit reviewed input and output directories required');
const temp=mkdtempSync(join(tmpdir(),'tala-transport-'));
const sha=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex');
try{
  const provenance=preparePublishedCohort(temp,{cohort,samples});
  const lib=createPackLibrary({libraryDir:join(temp,'data/packs/science-bow-2026'),artifactsDir:join(temp,'data/packs/artifacts'),
    mathLibraryDir:join(temp,'data/packs-math/mathematics-bow-2026'),mathArtifactsDir:join(temp,'data/packs-math/artifacts')});
  const ctx={user:{id:'synthetic-measurement',email:'synthetic@example.com'},config:{environment:'local'}} as Ctx;
  const all=new Map<string,{bytes:Buffer;type:string;role:string}>(),measurements=[];
  let repeatedLogical=0,repeatedGzip=0;
  mkdirSync(output,{recursive:true});
  for(const p of packs){
    const result=offlinePack(lib,ctx,p.id,'en'),inventory=result.inventory;
    const files=inventory.assets.filter(a=>a.role!=='export').map(a=>({a,bytes:Buffer.from(result.readAsset(a.sha256).binary)}));
    for(const {a,bytes}of files){assert.equal(bytes.length,a.bytes);assert.equal(sha(bytes),a.sha256);all.set(a.sha256,{bytes,type:a.type,role:a.role});}
    // A length-framed whole-pack transport; original bytes, no tar metadata noise.
    const framed=Buffer.concat(files.flatMap(({bytes})=>{const header=Buffer.alloc(4);header.writeUInt32BE(bytes.length);return[header,bytes];}));
    const t=performance.now(),packed=gzipSync(framed,{level:9}),compressionMs=performance.now()-t;
    const decodedStart=performance.now(),decoded=gunzipSync(packed),decompressionMs=performance.now()-decodedStart;
    assert.deepEqual(decoded,framed);let offset=0;
    for(const {a}of files){const n=decoded.readUInt32BE(offset);offset+=4;assert.equal(n,a.bytes);assert.equal(sha(decoded.subarray(offset,offset+n)),a.sha256);offset+=n;}
    assert.equal(offset,decoded.length);
    const perFile=files.reduce((n,f)=>n+gzipSync(f.bytes,{level:9}).length,0),logical=files.reduce((n,f)=>n+f.bytes.length,0);
    repeatedLogical+=logical;repeatedGzip+=perFile;
    const filename=p.id+'-viewer.gzip';writeFileSync(join(output,filename),packed);
    measurements.push({packId:p.id,files:files.length,logicalBytes:logical,perFileGzip9:perFile,wholePackGzip9:packed.length,
      compressionMs,decompressionMs,sha256:sha(packed),archive:filename,allOriginalHashesMatched:true});
  }
  const byType:Record<string,{files:number;logicalBytes:number;gzip9Bytes:number}>={};
  for(const f of all.values()){
    const row=byType[f.type]??={files:0,logicalBytes:0,gzip9Bytes:0};row.files++;row.logicalBytes+=f.bytes.length;row.gzip9Bytes+=gzipSync(f.bytes,{level:9}).length;
  }
  const uniqueLogical=[...all.values()].reduce((n,f)=>n+f.bytes.length,0),uniqueGzip=[...all.values()].reduce((n,f)=>n+gzipSync(f.bytes,{level:9}).length,0);
  const report={scope:'Two unchanged published English weekly-pack viewers; not a whole-library rescan',node:process.version,
    source:provenance,measurements,byType,dedup:{repeatedLogicalBytes:repeatedLogical,uniqueLogicalBytes:uniqueLogical,
      duplicateBytesAvoided:repeatedLogical-uniqueLogical,repeatedPerFileGzip9:repeatedGzip,uniquePerFileGzip9:uniqueGzip},
    peakProcessRssKiB:process.resourceUsage().maxRSS,limits:'Node process RSS includes TS/module loading and source construction. Browser and Android decode/memory are separate checks.'};
  writeFileSync(join(output,'transport.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}finally{rmSync(temp,{recursive:true,force:true});}
