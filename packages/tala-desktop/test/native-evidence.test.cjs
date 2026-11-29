const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {MARKER,profileEvidence,assertOwnedProfile,failureEvidence}=require('./native-evidence.cjs');
function fixture(fn){const temp=fs.mkdtempSync(path.join(os.tmpdir(),'tala-profile-control-'));try{const own=path.join(temp,'own'),profile=path.join(own,'profile');fs.mkdirSync(profile,{recursive:true,mode:0o700});fs.writeFileSync(path.join(profile,MARKER),'owned-marker',{flag:'wx',mode:0o600});fn({temp,own,profile});}finally{fs.rmSync(temp,{recursive:true,force:true});}}
test('canonical parent aliases identify the same owned profile (macOS /var shape)',()=>fixture(({temp,own,profile})=>{
  const alias=path.join(temp,'alias');fs.symlinkSync(own,alias,process.platform==='win32'?'junction':'dir');
  const proof=profileEvidence(alias,path.join(alias,'profile'),fs.realpathSync.native(profile),'owned-marker');
  assert.notEqual(proof.requested,proof.reported);assertOwnedProfile(proof);
}));
test('another profile is refused even with a copied marker and similar path prefix',()=>fixture(({own,profile})=>{
  const other=profile+'-other';fs.mkdirSync(other);fs.writeFileSync(path.join(other,MARKER),'owned-marker');
  assert.throws(()=>assertOwnedProfile(profileEvidence(own,profile,other,'owned-marker')),/exact test-owned profile/);
}));
test('missing or incorrect ownership marker cannot pass',()=>fixture(({own,profile})=>{
  assert.throws(()=>assertOwnedProfile(profileEvidence(own,profile,profile,'wrong-marker')),/match this launch cohort/);
  fs.unlinkSync(path.join(profile,MARKER));assert.throws(()=>assertOwnedProfile(profileEvidence(own,profile,profile,'owned-marker')),/regular file/);
}));
test('a replaced profile symlink is refused',()=>fixture(({temp,own,profile})=>{
  const other=path.join(temp,'outside');fs.renameSync(profile,other);fs.symlinkSync(other,profile,process.platform==='win32'?'junction':'dir');
  assert.throws(()=>assertOwnedProfile(profileEvidence(own,profile,profile,'owned-marker')),/inside the test-owned/);
}));
test('assertion evidence retains measured values and stack while redacting credentials',()=>{
  let error;try{assert.equal(4,3,'material badges');}catch(e){error=e;}
  const proof=failureEvidence(error);assert.equal(proof.actual,4);assert.equal(proof.expected,3);assert.match(proof.stack,/native-evidence.test.cjs/);
  const secret='in-run-password';const sanitized=failureEvidence(Object.assign(new Error(secret),{actual:{password:secret,detail:secret}}),[secret]);
  assert.equal(JSON.stringify(sanitized).includes(secret),false);assert.equal(sanitized.actual.password,'<redacted>');
});
