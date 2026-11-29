'use strict';
// Mutates only a temporary COPY of our made-up fixture, never published content.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
function syntheticUpdate(temp,p){
  const source=path.join(temp,'data',p.base,p.library,p.id,'en','pack.json');
  const old=fs.readFileSync(source),content=JSON.parse(old);
  assert.ok(content.title.startsWith('Synthetic'),'Updates may only alter made-up fixtures');
  const before=content.title,version=Number(/\(synthetic revision (\d+)\)$/.exec(before)?.[1]||1)+1;
  content.title=before.replace(/ \(synthetic revision \d+\)$/,'')+` (synthetic revision ${version})`;
  const bytes=Buffer.from(JSON.stringify(content));fs.writeFileSync(source,bytes);
  for(const file of [path.join(path.dirname(source),'review.json'),path.join(temp,'data',p.base,'artifacts',p.id,'en','manifest.json')]){
    const value=JSON.parse(fs.readFileSync(file));value.contentSha256=sha(bytes);fs.writeFileSync(file,JSON.stringify(value));
  }
  const indexPath=path.join(temp,'data',p.base,'index.json'),index=JSON.parse(fs.readFileSync(indexPath));
  index.packs.find(v=>v.packId===p.id).variants.en.title=content.title;fs.writeFileSync(indexPath,JSON.stringify(index));
  return {before,after:content.title,oldSource:sha(old),newSource:sha(bytes)};
}
module.exports={syntheticUpdate};
