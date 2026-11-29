import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
for(const [label,flag,saved,expected] of [['fresh RC','1',null,false],['fresh production','0',null,true],['explicit enable survives RC','1','true',true],['explicit pause survives','0','false',false]] as const) {
 test(label+': download preference gates actual work',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'hiraia-download-default-'));const outfile=join(dir,'test.mjs');const key='__pref_'+label.replace(/\W/g,'');let stored:string|null=saved;
  (globalThis as any)[key]={getItem:async()=>stored,setItem:async(_k:string,v:string)=>{stored=v;}};
  await build({entryPoints:[resolve('packages/mobile/src/engine/modelDownloadControl.ts')],outfile,bundle:true,format:'esm',platform:'node',define:{'process.env.EXPO_PUBLIC_HIRAIA_RC_ON_DEMAND':JSON.stringify(flag)},plugins:[{name:'fixture',setup(b){b.onResolve({filter:/^@react-native-async-storage\/async-storage$/},()=>({path:'storage',namespace:'fixture'}));b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:`export default globalThis[${JSON.stringify(key)}]`,loader:'js'}));}}]});
  const m=await import(pathToFileURL(outfile).href);await m.initializeModelDownloadPreference();assert.equal(m.modelDownloadPreference().enabled,expected);let called=false;let paused=false;
  const pending=m.withModelDownloadControl(async()=>{called=true;return 'download';},()=>{paused=true;});await new Promise(r=>setTimeout(r,5));assert.equal(called,expected);
  if(!expected){assert.equal(paused,true);await m.setModelDownloadsEnabled(true);}
  assert.equal(await pending,'download');assert.equal(called,true);await m.setModelDownloadsEnabled(false);assert.equal(stored,'false');
 });
}
