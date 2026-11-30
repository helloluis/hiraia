import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {gunzipSync} from 'node:zlib';
import {createTestServer} from '@hiraia/tala-server/testing';
import {PackIndex,type OfflinePack} from '@hiraia/tala-core/contracts';
import {createPacksModule} from './index';
const sha=(v:string|Uint8Array)=>createHash('sha256').update(v).digest('hex');
function fixture(t:{after:(fn:()=>void)=>void}){
  const root=mkdtempSync(join(tmpdir(),'tala-offline-routes-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const library=join(root,'library','science-bow-2026'),artifacts=join(root,'artifacts'),id='sci26-g4-t1-w08';
  const source=new URL('./test-fixtures/offline-synthetic/',import.meta.url);
  const p=JSON.parse(readFileSync(new URL('pack.json',source),'utf8')),review=JSON.parse(readFileSync(new URL('review.json',source),'utf8'));
  // Visible synthetic unit fixture only; actual published-reader checks use the
  // owner's immutable sample files separately, never these parser-only bytes.
  p.packId=id;p.grade='4';p.term=1;p.week=8;review.packId=id;p.title='Synthetic route fixture';for(const slide of p.slides)slide.image=null;
  const content=JSON.stringify(p);review.contentSha256=sha(content);review.publication='draft';review.teacherReview=null;
  mkdirSync(join(library,id,'en'),{recursive:true});mkdirSync(join(artifacts,id,'en','previews'),{recursive:true});
  writeFileSync(join(library,id,'en','pack.json'),content);writeFileSync(join(library,id,'en','review.json'),JSON.stringify(review));
  const file=Buffer.from('%PDF synthetic route fixture only'),files=[{kind:'guide',name:'guide.pdf',bytes:file.length,sha256:sha(file)}];
  writeFileSync(join(artifacts,id,'en','guide.pdf'),file);writeFileSync(join(artifacts,id,'en','manifest.json'),JSON.stringify({packId:id,language:'en',contentSha256:sha(content),previews:1,files}));
  writeFileSync(join(artifacts,id,'en','previews','thumb-01.webp'),Buffer.from('synthetic preview'));
  const variant=(language:'en'|'fil')=>({language,status:language==='en'?'draft':'not_built',title:language==='en'?p.title:null,viewable:language==='en',files:language==='en'?files:[],slideCount:language==='en'?p.slides.length:null,illustratedSlides:null,review:null});
  const index=PackIndex.parse({subject:'science',curriculumVersion:'science-bow-2026',libraryVersion:'fixture',reviewerView:true,counts:{targets:1,approved:0,draft:1,needsWork:0,failed:0,notBuilt:0},packs:[{packId:id,grade:'4',term:1,week:8,topic:p.title,competencyIds:[],status:'draft',viewable:true,variants:{en:variant('en'),fil:variant('fil')}}]});
  writeFileSync(join(root,'library','index.json'),JSON.stringify(index));
  return {id,file,library,artifacts};
}
test('offline routes keep draft visibility, variant/hash scope, private bytes and exact offset boundaries',async context=>{
  const f=fixture(context),server=createTestServer({modules:[createPacksModule({libraryDir:f.library,artifactsDir:f.artifacts})],quiet:true});
  try{
    assert.equal((await server.request('GET',`/packs/offline/${f.id}?lang=en`)).status,404);
    assert.equal((await server.request('GET',`/packs/offline/${f.id}/assets/${sha(f.file)}?lang=en`)).status,404);
    const teacher=await server.registerUser(),auth={token:teacher.token};
    const response=await server.request('GET',`/packs/offline/${f.id}?lang=en`,auth);assert.equal(response.status,200);
    const pack=await response.json() as OfflinePack;assert.equal(pack.packId,f.id);
    const document=pack.materials[0]!.document,base=`/packs/offline/${f.id}/assets/${document}?lang=en`;
    assert.equal((await server.request('GET',base+'&encoding=unknown',auth)).status,400);
    assert.equal((await server.request('GET',base+'&encoding=gzip&offset=1',auth)).status,400);
    assert.equal((await server.request('GET',base+'&encoding=gzip')).status,404);
    const identity=await server.request('GET',base,auth),original=Buffer.from(await identity.arrayBuffer());
    const gzip=await server.request('GET',base+'&encoding=gzip',auth);
    assert.equal(gzip.status,200);assert.equal(gzip.headers.get('content-type'),'application/gzip');
    assert.equal(gzip.headers.get('content-encoding'),null);assert.equal(gzip.headers.get('cache-control'),'private, max-age=0');
    const compressed=Buffer.from(await gzip.arrayBuffer());assert.deepEqual(gunzipSync(compressed),original);assert.equal(sha(original),document);
    const second=await server.request('GET',base+'&encoding=gzip',auth);assert.deepEqual(Buffer.from(await second.arrayBuffer()),compressed);
    const file=pack.exports[0]!;
    assert.equal((await server.request('GET',`/packs/offline/${f.id}/assets/${file.asset}?lang=en&encoding=gzip`,auth)).status,400,'already-compressed formats keep identity transfer');
    for(const offset of [0,f.file.length-1]){
      const r=await server.request('GET',`/packs/offline/${f.id}/assets/${file.asset}?lang=en&offset=${offset}`,auth);
      assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'private, max-age=0');assert.deepEqual(Buffer.from(await r.arrayBuffer()),f.file.subarray(offset));
    }
    for(const suffix of [`${file.asset}?lang=en&offset=${f.file.length}`,`${'a'.repeat(64)}?lang=en`,`${file.asset}?lang=fil`])assert.equal((await server.request('GET',`/packs/offline/${f.id}/assets/${suffix}`,auth)).status,404);
    for(const offset of ['-1','1.5','134217728','NaN'])assert.equal((await server.request('GET',`/packs/offline/${f.id}/assets/${file.asset}?lang=en&offset=${offset}`,auth)).status,400);
    assert.equal((await server.request('GET',`/packs/offline/sci26-g4-t1-w09/assets/${file.asset}?lang=en`,auth)).status,404,'another pack cannot fetch by a bare shared hash');
    // Original route meanings remain separate from the new longer paths.
    for(const [url,status] of [[`/packs/index`,200],[`/packs/${f.id}?lang=en`,200],[`/packs/${f.id}/files/guide?lang=en`,200],[`/packs/${f.id}/previews/1?lang=en`,200],[`/packs/${f.id}/media/missing?lang=en`,404]] as const){const r=await server.request('GET',url,auth);assert.equal(r.status,status,url);await r.arrayBuffer();}
    writeFileSync(join(f.artifacts,f.id,'en','guide.pdf'),Buffer.from('changed bytes'));
    assert.equal((await server.request('GET',`/packs/offline/${f.id}/assets/${file.asset}?lang=en`,auth)).status,404);
  }finally{server.close();}
});
