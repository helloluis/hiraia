'use strict';
// OS-protected keys never enter a renderer. A persisted offline authorization is
// bound to the exact still-present session cookie. Logout/switch locks it, while
// the encrypted saved files and per-account key remain for that account's return.
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { atomicPrivate, hash, MaterialError } = require('./store.cjs');
const USER = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
class AccountVault {
  constructor(root,{protect,unprotect,binding,onLock=()=>{}}){
    this.root=root;this.protect=protect;this.unprotect=unprotect;this.binding=binding;this.onLock=onLock;
    this.active=null;this.keys=new Map();this.epoch=0;this.restorePromise=null;this.mutations=Promise.resolve();
  }
  async mutate(fn){const next=this.mutations.catch(()=>{}).then(fn);this.mutations=next;return next;}
  async protectedRead(file){
    const s=await fs.lstat(file).catch(e=>{if(e.code==='ENOENT')return null;throw e;});
    if(!s)return null;
    if(!s.isFile()||s.isSymbolicLink()||s.size>65536)throw new MaterialError('integrity_failed');
    try{return JSON.parse(await this.unprotect(await fs.readFile(file)));}catch{throw new MaterialError('storage_unavailable');}
  }
  async protectedWrite(file,value){
    try{await atomicPrivate(file,await this.protect(JSON.stringify(value)));}catch(e){
      if(['ENOSPC','EDQUOT'].includes(e.code))throw new MaterialError('storage_full');
      if(e instanceof MaterialError)throw e;throw new MaterialError('storage_unavailable');
    }
  }
  async restore(){
    if(this.restorePromise)return this.restorePromise;
    const epoch=this.epoch;
    return this.restorePromise=(async()=>{
      const saved=await this.protectedRead(path.join(this.root,'active.tala'));
      const binding=await this.binding();
      if(epoch===this.epoch&&saved&&USER.test(saved.id)&&binding&&saved.binding===binding)this.active=saved;
    })().catch(()=>{this.active=null;});
  }
  scope(){return this.active?.id??'public';}
  async lock(){
    ++this.epoch;this.active=null;this.restorePromise=Promise.resolve();this.onLock();
    // Removing the authorization pointer does not remove retained keys/content.
    await this.mutate(()=>fs.unlink(path.join(this.root,'active.tala')).catch(e=>{if(e.code!=='ENOENT')throw new MaterialError('storage_unavailable');}));
  }
  async verify(fetchMe){
    // lock revokes synchronously. Capture that epoch before disk cleanup waits,
    // so a later logout/switch cannot be mistaken for this verification's lock.
    const locked=this.lock(),epoch=this.epoch;await locked;
    if(epoch!==this.epoch)return false;
    const binding=await this.binding();if(!binding)return false;
    const user=await fetchMe();
    if(!user||!USER.test(user.id)||epoch!==this.epoch||await this.binding()!==binding)return false;
    const value={schema:1,id:user.id,binding};
    await this.mutate(async()=>{if(epoch===this.epoch)await this.protectedWrite(path.join(this.root,'active.tala'),value);});
    if(epoch!==this.epoch)return false;
    this.active=value;return true;
  }
  async keyForScope(scope){
    await this.restore();
    if(scope!==this.scope())return null;
    if(this.active&&await this.binding()!==this.active.binding){await this.lock();return null;}
    if(!this.keys.has(scope))this.keys.set(scope,(async()=>{
      const file=path.join(this.root,'keys',hash(scope)+'.tala');
      const old=await this.protectedRead(file);
      if(old){
        if(old.scope!==hash(scope)||typeof old.key!=='string'||!/^[a-f0-9]{64}$/.test(old.key))throw new MaterialError('integrity_failed');
        return Buffer.from(old.key,'hex');
      }
      const key=crypto.randomBytes(32);await this.protectedWrite(file,{scope:hash(scope),key:key.toString('hex')});return key;
    })().catch(e=>{this.keys.delete(scope);throw e;}));
    const key=await this.keys.get(scope);return scope===this.scope()?key:null;
  }
}
module.exports={AccountVault};
