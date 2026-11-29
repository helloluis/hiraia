import {BrowserMaterialStore} from '../../../../tala-web/src/features/offline/browser-store';
import {storedMaterialActions} from '../../../../tala-web/src/features/offline/stored-client';
import {OfflinePack} from '../../../../tala-core/src/contracts/offline';
import {MaterialDownloads} from '../../../../tala-web/src/features/offline/shared/downloads.cjs';
import {MaterialError} from '../../../../tala-web/src/features/offline/shared/errors.cjs';
import type {KvCache} from '../../../../tala-web/src/data/cache';
import type {BatchStatus,OfflineClient} from '../../../../tala-web/src/features/offline/api';

declare global {interface Window {
  TalaNative:{request(value:string):void};
  __talaReply:(id:string,result:{ok:boolean;value?:unknown;code?:string})=>void;
}}
const encode=(value:unknown):string=>JSON.stringify(value,(_k,v)=>v instanceof Uint8Array?{talaBytes:'u8',value:base64(v)}:v instanceof ArrayBuffer?{talaBytes:'buffer',value:base64(new Uint8Array(v))}:v);
const decode=(value:string):any=>JSON.parse(value,(_k,v)=>v?.talaBytes==='u8'?unbase64(v.value):v?.talaBytes==='buffer'?unbase64(v.value).buffer:v);
export function base64(bytes:Uint8Array){let s='';for(let n=0;n<bytes.length;n+=8192)s+=String.fromCharCode(...bytes.subarray(n,n+8192));return btoa(s);}
export function unbase64(value:string){return Uint8Array.from(atob(value),c=>c.charCodeAt(0));}
export async function androidClient(){
  let serial=0;
  const pending=new Map<string,{resolve:(value:any)=>void;reject:(error:Error)=>void;timer:ReturnType<typeof setTimeout>}>();
  window.__talaReply=(id,result)=>{const p=pending.get(id);if(!p)return;pending.delete(id);clearTimeout(p.timer);if(result.ok)p.resolve(result.value);else p.reject(new MaterialError(result.code??'storage_unavailable'));};
  const call=(action:string,input:unknown={},timeout=30000):Promise<any>=>new Promise((resolve,reject)=>{
    const id=String(++serial),timer=setTimeout(()=>{pending.delete(id);reject(new MaterialError('storage_unavailable'));},timeout);
    pending.set(id,{resolve,reject,timer});window.TalaNative.request(JSON.stringify({id,action,input}));
  });
  const identity=await call('identity'),scope=identity.scope;
  if(!/^(public|[a-zA-Z0-9-]{1,100})$/.test(scope))throw new MaterialError('access_denied');
  const raw=unbase64(await call('key'));
  const key=await crypto.subtle.importKey('raw',new Uint8Array(raw),{name:'AES-GCM'},false,['encrypt','decrypt']);raw.fill(0);
  const cache:KvCache={
    async get(k){const v=await call('get',{key:k});return v===null?null:decode(v);},
    async set(k,v){await call('set',{key:k,value:encode(v)});},
    async remove(k){await call('remove',{key:k});},
    async keys(prefix){return call('keys',{prefix});},
    async clear(){throw new MaterialError('access_denied');},
  };
  const store=new BrowserMaterialStore(async s=>{
    if(s!==scope||(await call('identity')).scope!==scope)return null;return key;
  },{cache,availableBytes:async()=>call('available'),createDigest:async()=>{
    const id=await call('hashBegin');let closed=false;
    return {
      update:async bytes=>{await call('hashUpdate',{id,bytes:base64(bytes)});},
      finish:async()=>{const hash=await call('hashFinish',{id});closed=true;return hash;},
      close:async()=>{if(!closed){closed=true;await call('hashClose',{id}).catch(()=>{});}},
    };
  }});
  const fetchLocal=async(path:string,{signal}:{signal?:AbortSignal}={}):Promise<Response>=>{
    if(signal?.aborted)throw new MaterialError('cancelled');
    const response=await call('fetchOpen',{path}),id=response.id;
    if(!id)return new Response(null,{status:response.status,headers:response.headers});
    let closed=false;
    const close=async()=>{if(closed)return;closed=true;await call('fetchClose',{id}).catch(()=>{});signal?.removeEventListener('abort',abort);};
    const abort=()=>{void close();};signal?.addEventListener('abort',abort,{once:true});
    return new Response(new ReadableStream<Uint8Array>({
      async pull(controller){try{if(closed||signal?.aborted)throw new MaterialError('cancelled');const v=await call('fetchRead',{id});if(v===null){await close();controller.close();}else controller.enqueue(unbase64(v));}catch(e){await close();controller.error(e);}},
      cancel:close,
    },{highWaterMark:0}),{status:response.status,headers:response.headers});
  };
  const listeners=new Set<(s:BatchStatus|null)=>void>();
  const manager=new MaterialDownloads({store,scope:()=>scope,fetch:fetchLocal,validatePack:v=>OfflinePack.parse(v),notify:s=>{for(const fn of listeners)fn(s);}});
  const invoke=storedMaterialActions({store,manager,scopeNow:()=>scope,fetchLocal,storage:'device',persist:async()=>true,persisted:async()=>null});
  const client:NonNullable<Window['talaOffline']>={invoke,subscribe(fn){listeners.add(fn);return()=>{listeners.delete(fn);};},
    openLibrary:async()=>{},openOnline:async()=>{await manager.pause();await call('close');},
    async exportFile(id){
      const m=(await store.inspect(scope,id)).saved;
      if(!m||m.kind!=='file'||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,180}\.(pdf|pptx)$/.test(m.title))throw new MaterialError('invalid_selection');
      const asset=m.assets.find(a=>a.sha256===m.document);
      if(!asset)throw new MaterialError('invalid_selection');
      const exportId=await call('exportBegin',{name:m.title,hash:m.document,bytes:asset.bytes});
      try {
        for await(const bytes of store.readChunks(scope,id,m.document))await call('exportWrite',{id:exportId,bytes:base64(bytes)});
        return await call('exportFinish',{id:exportId},190000);
      } finally { await call('exportCancel',{id:exportId}).catch(()=>{}); }
    },
  };
  window.addEventListener('pagehide',()=>manager.revoke(),{once:true});
  return{client,language:identity.language==='en'?'en' as const:'fil' as const};
}
