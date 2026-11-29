'use strict';
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const {AccountVault}=require('../src/offline/vault.cjs');
const {hash}=require('../src/offline/store.cjs');
async function fixture(t){
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'tala-vault-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  // A test OS protector, never shipped or confused with native Keychain/DPAPI evidence.
  const key=crypto.randomBytes(32);let cookie=hash('synthetic-cookie-A');
  const config={binding:async()=>cookie,protect:s=>{
    const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',key,iv);
    return Buffer.concat([iv,c.update(s),c.final(),c.getAuthTag()]);
  },unprotect:b=>{const c=crypto.createDecipheriv('aes-256-gcm',key,b.subarray(0,12));c.setAuthTag(b.subarray(-16));return Buffer.concat([c.update(b.subarray(12,-16)),c.final()]).toString();}};
  return {root,config,make:()=>new AccountVault(root,config),cookie:v=>{cookie=v;}};
}
module.exports={fixture};
