/** Test APK assets only. Always uses the committed, authored synthetic cohort;
 * there is deliberately no option for a private or production fixture path. */
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {createPackLibrary} from '../../tala-server/src/modules/packs/library';
import {offlinePack} from '../../tala-server/src/modules/packs/offline';
import type {Ctx} from '../../tala-server/src/kernel/types';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../../..');
const require=createRequire(import.meta.url);
const {preparePublishedCohort,packs}=require('../../tala-desktop/test/published-cohort.cjs');
const source=join(root,'packages/tala-desktop/test/fixtures/offline-synthetic');
const output=join(root,'packages/tala-mobile/modules/tala-offline/android/src/androidTest/assets/offline-fixture');
const temporary=mkdtempSync(join(tmpdir(),'tala-android-synthetic-'));
const hash=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex');
const routes:Record<string,{file:string;type:string;bytes:number}>={};
const accounts=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222'];
try {
  if(!readFileSync(join(source,'README.md'),'utf8').includes('synthetic'))throw new Error('Authored synthetic fixture required');
  for(const name of ['TALA_PACKS_LIBRARY_DIR','TALA_PACKS_ARTIFACTS_DIR','TALA_PACKS_MATH_LIBRARY_DIR','TALA_PACKS_MATH_ARTIFACTS_DIR']){
    if(process.env[name])throw new Error('Refuse environment override of test-only library: '+name);
  }
  preparePublishedCohort(temporary,{cohort:join(source,'cohort'),samples:join(source,'samples')});
  const data=join(temporary,'data');
  const library=createPackLibrary({libraryDir:join(data,'packs/science-bow-2026'),artifactsDir:join(data,'packs/artifacts'),
    mathLibraryDir:join(data,'packs-math/mathematics-bow-2026'),mathArtifactsDir:join(data,'packs-math/artifacts')});
  const ctx={user:{id:accounts[0],email:'android-local-synthetic@example.com'},config:{environment:'local'}} as Ctx;
  mkdirSync(join(output,'blobs'),{recursive:true});
  function put(path:string,bytes:Uint8Array,type:string){
    const sha=hash(bytes);writeFileSync(join(output,'blobs',sha),bytes);
    routes[path]={file:sha,type,bytes:bytes.length};
  }
  const inventories=[];
  for(const p of packs){
    const index=library.loadIndex(p.subject);
    put(`/api/v1/packs/index?subject=${p.subject}`,Buffer.from(JSON.stringify(index)),'application/json');
    const view=offlinePack(library,ctx,p.id,'en');
    if(!view.inventory.title?.toLowerCase().includes('synthetic'))throw new Error('Only synthetic teaching text may enter the test APK');
    put(`/api/v1/packs/offline/${p.id}?lang=en`,Buffer.from(JSON.stringify(view.inventory)),'application/json');
    for(const asset of view.inventory.assets){
      const bytes=view.readAsset(asset.sha256).binary;
      if(hash(bytes)!==asset.sha256||bytes.length!==asset.bytes)throw new Error('Fixture asset integrity');
      put(asset.path,bytes,asset.type);
    }
    inventories.push(view.inventory);
  }
  const metadata={schema:1,synthetic:true,sourceCommit:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),
    accounts,routes,inventories,limits:'Test APK only; process-local fake transport; never a production credential or HTTP socket.'};
  writeFileSync(join(output,'fixture.json'),JSON.stringify(metadata));
  const unique=new Map(Object.values(routes).map(r=>[r.file,r.bytes]));
  for(const [file,bytes] of unique){const read=readFileSync(join(output,'blobs',file));if(read.length!==bytes||hash(read)!==file)throw new Error('Readback failed');}
  console.log(JSON.stringify({sourceCommit:metadata.sourceCommit,synthetic:true,routes:Object.keys(routes).length,uniqueFiles:unique.size,
    bytes:[...unique.values()].reduce((a,b)=>a+b,0),manifestSha256:hash(readFileSync(join(output,'fixture.json')))}));
} finally {rmSync(temporary,{recursive:true,force:true});}
