import { OfflinePack } from '../../../../tala-core/src/contracts/offline';
import { MaterialDownloads } from './shared/downloads.cjs';
import { MaterialError } from './shared/errors.cjs';
import { createIdbCache } from '@/data/cache';
import { BrowserMaterialStore } from './browser-store';
import { offlineScope, restoreAllowed, acceptOfflineAccount, subscribeOfflineAccount, lockOfflineAccount } from './session-state';
import type { OfflineClient, BatchStatus } from './api';
import {storedMaterialActions} from './stored-client';

export async function createBrowserClient() {
  const control=createIdbCache('tala-offline-control-v1'), listeners=new Set<(s:BatchStatus|null)=>void>();
  const keys=new Map<string,Promise<CryptoKey>>();
  const notify=(status:BatchStatus|null)=>{for(const fn of listeners)fn(status);};
  const fetchLocal=async(path:string,options:{signal?:AbortSignal}={})=>{
    // No redirect can turn a catalogue path into an arbitrary authenticated fetch.
    if(!/^\/api\/v1\/(packs\/|auth\/me$)/.test(path))throw new MaterialError('access_denied');
    return fetch(path,{credentials:offlineScope()==='public'&&path!=='/api/v1/auth/me'?'omit':'same-origin',redirect:'error',cache:'no-store',signal:options.signal});
  };
  const keyForScope=async(scope:string)=>{
    if(scope!==offlineScope())return null;
    if(!keys.has(scope))keys.set(scope,(async()=>{
      const saved=await control.get<CryptoKey>(`key:${scope}`);if(saved)return saved;
      const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);await control.set(`key:${scope}`,key);return key;
    })().catch(e=>{keys.delete(scope);throw e;}));
    const key=await keys.get(scope)!;
    if(scope!==offlineScope())return null;
    return key;
  };
  const store=new BrowserMaterialStore(keyForScope);
  const manager=new MaterialDownloads({store,scope:offlineScope,fetch:fetchLocal,validatePack:v=>OfflinePack.parse(v),notify});
  subscribeOfflineAccount(()=>{manager.revoke();notify(null);});
  let channel:BroadcastChannel|undefined;
  if(typeof BroadcastChannel!=='undefined'){
    channel=new BroadcastChannel('tala-offline-account-v1');
    channel.onmessage=()=>{lockOfflineAccount();manager.revoke();};
  }
  // Only the same still-signed-in cached account can restore a previous explicit
  // session. Signing out invalidates this marker; no account picker unlocks saves.
  const startupToken=restoreAllowed();
  if(startupToken){
    const user=await createIdbCache().get<{id:string}>('auth.user'), prior=await control.get<string>('active');
    if(restoreAllowed()&&user?.id===prior&&prior&&/^[a-zA-Z0-9-]{1,100}$/.test(prior))acceptOfflineAccount(prior);
  }
  const applySession=async(event:'verified'|'lock',userId:string|undefined,stillCurrent:()=>boolean)=>{
    manager.revoke();channel?.postMessage('lock');
    if(event==='lock'){await control.remove('active');return true;}
    if(!userId||!/^[a-zA-Z0-9-]{1,100}$/.test(userId))return false;
    const r=await fetchLocal('/api/v1/auth/me');if(!r.ok)return false;
    const response=await r.json();if(response?.user?.id!==userId||!stillCurrent())return false;
    await control.set('active',userId);
    if(!stillCurrent())return false;
    acceptOfflineAccount(userId);return true;
  };
  const handle=storedMaterialActions({store,manager,scopeNow:offlineScope,fetchLocal,storage:'browser',
    persist:async()=>await navigator.storage?.persist?.()??false,
    persisted:async()=>await navigator.storage?.persisted?.().catch(()=>false)??false});
  const client:OfflineClient={invoke:handle,subscribe(fn){listeners.add(fn);return()=>{listeners.delete(fn);};}};
  return {client,applySession};
}
