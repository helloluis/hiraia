'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const packs=[{id:'sci26-g5-t2-w10',subject:'science',base:'packs',library:'science-bow-2026'},
  {id:'math26-g5-t2-w10',subject:'mathematics',base:'packs-math',library:'mathematics-bow-2026'}];
function preparePublishedCohort(temp,{cohort,samples}){
  const report={samples:[]};
  fs.cpSync(cohort,path.join(temp,'data'),{recursive:true,errorOnExist:true,force:false});
  for(const p of packs){
    const dir=path.join(temp,'data',p.base,'artifacts',p.id,'en');fs.mkdirSync(dir,{recursive:true});
    const manifestBytes=fs.readFileSync(path.join(samples,`sample__${p.id}_en_manifest.json`));
    const manifest=JSON.parse(manifestBytes),source=fs.readFileSync(path.join(temp,'data',p.base,p.library,p.id,'en','pack.json'));
    const review=JSON.parse(fs.readFileSync(path.join(temp,'data',p.base,p.library,p.id,'en','review.json')));
    assert.equal(sha(source),manifest.contentSha256);assert.equal(review.contentSha256,manifest.contentSha256);
    assert.equal(review.publication,'draft');assert.equal(review.teacherReview,null);assert.equal(review.expertReview,null);
    fs.writeFileSync(path.join(dir,'manifest.json'),manifestBytes);
    for(const file of manifest.files){
      const from=path.join(samples,`sample__${p.id}_en_${file.name}`);if(!fs.existsSync(from))continue;
      const bytes=fs.readFileSync(from);assert.equal(bytes.length,file.bytes);assert.equal(sha(bytes),file.sha256);
      fs.writeFileSync(path.join(dir,file.name),bytes);
    }
    const index=JSON.parse(fs.readFileSync(path.join(samples,`packs-index-${p.subject}.json`)));
    // Deliberate bounded fixture inventory, original entries and draft labels.
    // Filipino editions stay listed but unavailable on this sample-only server;
    // successful download tests explicitly select the supplied English edition.
    index.packs=index.packs.filter(v=>v.packId===p.id);assert.equal(index.packs.length,1);
    fs.writeFileSync(path.join(temp,'data',p.base,'index.json'),JSON.stringify(index));
    report.samples.push({packId:p.id,language:'en',contentSha256:manifest.contentSha256,manifestSha256:sha(manifestBytes),publication:review.publication});
  }
  return report.samples;
}
module.exports={preparePublishedCohort,packs};
