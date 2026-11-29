const {test}=require('node:test');
const assert=require('node:assert/strict');
const file=require.resolve('../app.config.js');
const config=require('../app.json').expo;
function candidate(env){
 const saved={...process.env};
 try{Object.assign(process.env,{HIRAIA_V05_RC:'1',HIRAIA_V05_FINAL:'1',HIRAIA_CARD_VIEWPORT_CANDIDATE:'0',HIRAIA_APK_VARIANT:'android'},env);delete require.cache[file];return require(file)({config});}
 finally{process.env=saved;delete require.cache[file];}
}
test('manual layout candidate upgrades code51 while preserving native identity and frozen RC flags',()=>{
 const before=candidate({});const after=candidate({HIRAIA_CARD_VIEWPORT_CANDIDATE:'1'});
 assert.equal(before.android.versionCode,51);assert.equal(after.android.versionCode,53);assert.equal(after.version,'0.5.1-rc.2');
 assert.equal(after.android.package,'com.hiraia.app');assert.equal(after.scheme,before.scheme);
 assert.equal(after.updates.enabled,false);assert.equal(after.updates.checkAutomatically,'NEVER');
 assert.deepEqual(after.extra,before.extra);assert.deepEqual(after.plugins,before.plugins);
 assert.deepEqual({...after,version:before.version,name:before.name,android:{...after.android,versionCode:51}},before);
});
test('candidate flag cannot accidentally select a different package or unpinned voice mode',()=>{
 assert.throws(()=>candidate({HIRAIA_CARD_VIEWPORT_CANDIDATE:'1',HIRAIA_V05_FINAL:'0'}));
 assert.throws(()=>candidate({HIRAIA_CARD_VIEWPORT_CANDIDATE:'1',HIRAIA_V05_RC:'0'}));
});
