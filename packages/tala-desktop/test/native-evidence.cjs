// Test-driver diagnostics only. Never changes the application's storage path.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const MARKER='.tala-native-test-owner';
function profileEvidence(temp,profile,userData,owner){
  const canonical=p=>fs.realpathSync.native(p);
  const result={requested:profile,reported:userData,canonicalTemp:canonical(temp),canonicalRequested:canonical(profile),canonicalReported:canonical(userData)};
  const marker=path.join(result.canonicalReported,MARKER);
  const stat=fs.statSync(userData);
  Object.assign(result,{uid:stat.uid,mode:(stat.mode&0o777).toString(8),directory:stat.isDirectory(),requestedIsSymlink:fs.lstatSync(profile).isSymbolicLink(),markerRegular:false,markerMatches:false});
  try{result.markerRegular=fs.lstatSync(marker).isFile();result.markerMatches=result.markerRegular&&fs.readFileSync(marker,'utf8')===owner;}catch{}
  return result;
}
function assertOwnedProfile(result){
  assert.equal(result.canonicalRequested,path.join(result.canonicalTemp,'profile'),'requested profile must remain inside the test-owned temporary directory');
  assert.equal(result.requestedIsSymlink,false,'profile must not be replaced with a symlink');
  assert.equal(result.canonicalReported,result.canonicalRequested,'app userData must be the exact test-owned profile');
  assert.equal(result.directory,true,'profile must be a directory');
  if(typeof process.getuid==='function')assert.equal(result.uid,process.getuid(),'profile must belong to the test runner');
  assert.equal(result.markerRegular,true,'test-owned marker must be a regular file, not a symlink');
  assert.equal(result.markerMatches,true,'test-owned marker must match this launch cohort');
}
function failureEvidence(error,secrets=[]){
  const scrub=text=>{
    let value=String(text);
    for(const secret of secrets)if(secret)value=value.replaceAll(secret,'<redacted>');
    return value.slice(0,12000);
  };
  const value=(v,depth=0)=>{
    if(v===undefined)return null;
    if(v===null||typeof v==='boolean'||typeof v==='number')return v;
    if(typeof v==='string')return scrub(v);
    if(depth>=3)return '<nested value>';
    if(Array.isArray(v))return v.slice(0,30).map(x=>value(x,depth+1));
    if(typeof v==='object')return Object.fromEntries(Object.entries(v).slice(0,30).map(([k,v])=>[k,/password|cookie|token|secret|authorization/i.test(k)?'<redacted>':value(v,depth+1)]));
    return scrub(v);
  };
  return {name:error.name,message:scrub(error.message),stack:scrub(error.stack||''),operator:error.operator??null,actual:value(error.actual),expected:value(error.expected)};
}
module.exports={MARKER,profileEvidence,assertOwnedProfile,failureEvidence};
