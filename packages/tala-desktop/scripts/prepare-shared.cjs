'use strict';
// The production web host checks out tala-web, not tala-desktop. Keep the portable
// engine in the web package and copy these exact files into the isolated desktop
// package before tests/builds. No dependency resolution, network or source edits.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
function prepareShared(){
  const source=path.resolve(__dirname,'../../tala-web/src/features/offline/shared');
  const out=path.resolve(__dirname,'../src/offline/generated/shared');
  fs.mkdirSync(out,{recursive:true});const result=[];
  for(const name of ['downloads.cjs','errors.cjs','transfer.cjs']){
    const bytes=fs.readFileSync(path.join(source,name));fs.writeFileSync(path.join(out,name),bytes);
    if(!fs.readFileSync(path.join(out,name)).equals(bytes))throw new Error('Shared offline runtime copy mismatch');
    result.push({name,bytes:bytes.length,sha256:crypto.createHash('sha256').update(bytes).digest('hex')});
  }
  return result;
}
if(require.main===module)console.log(JSON.stringify(prepareShared()));
module.exports={prepareShared};
