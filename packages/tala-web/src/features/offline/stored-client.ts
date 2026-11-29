import {PackDetail,PackIndex,type PackFileKind} from '@hiraia/tala-core/contracts';
import {OfflinePack} from '../../../../tala-core/src/contracts/offline';
import {MaterialDownloads} from './shared/downloads.cjs';
import {MaterialError} from './shared/errors.cjs';
import type {BrowserMaterialStore} from './browser-store';
import type {OfflineClient,OfflineActions,LocalSummary,SavedMaterial} from './api';
const FILES:PackFileKind[]=['plans','guide','slides','exercises','solutions','diagrams','templates'];
/** Same validated library operations on browser and Android app-managed storage. */
export function storedMaterialActions({store,manager,scopeNow,fetchLocal,storage,persist,persisted}:{
  store:BrowserMaterialStore;manager:MaterialDownloads;scopeNow:()=>string;
  fetchLocal:(path:string,options?:{signal?:AbortSignal})=>Promise<Response>;
  storage:'browser'|'device';persist:()=>Promise<boolean>;persisted:()=>Promise<boolean|null>;
}):OfflineClient['invoke']{
  const summary=async():Promise<LocalSummary>=>{
    const scope=scopeNow(), listed=await store.list(scope), materials=[];
    const assets=new Map<string,{sha256:string;bytes:number}>(),editions=new Map<string,Set<string>>();
    for(const m of listed){
      const status=await manager.inspect(m.id);materials.push({id:m.id,...status});
      for(const a of [...(status.saved?.assets??[]),...(status.pending?.assets??[])])assets.set(a.sha256,a);
      if(m.kind!=='file'){
        const id=m.id.slice(0,m.id.lastIndexOf(':'));if(!editions.has(id))editions.set(id,new Set());
        if(status.saved)editions.get(id)!.add(m.kind);
      }
    }
    let logicalBytes=0,partialBytes=0,files=0;
    for(const a of assets.values())if(await store.valid(scope,a)){logicalBytes+=a.bytes;files++;}
    else try{partialBytes+=(await store.scan(scope,a,true)).bytes;}catch{/* A failed integrity check never counts as a saved file. */}
    return {materials,logicalBytes,partialBytes,files,complete:[...editions.values()].filter(v=>v.size===3).length,
      partial:[...editions.values()].filter(v=>v.size<3).length,availableBytes:await store.availableBytes().catch(()=>null),
      storage,persistence:await persisted()};
  };
  const handle=async(action:keyof OfflineActions,input:any):Promise<any>=>{
    const scope=scopeNow();
    switch(action){
      case 'identity':return {account:scope!=='public'};
      case 'catalogue':{
        const values=[];
        for(const subject of ['science','mathematics']){
          let index=await store.json(scope,'catalogues',subject);
          if(input?.refresh||!index){
            const r=await fetchLocal(`/api/v1/packs/index?subject=${subject}`);
            if(r.ok){index=PackIndex.parse(await r.json());if(scope!==scopeNow())throw new MaterialError('access_denied');await store.json(scope,'catalogues',subject,index);}
            else if(r.status!==404||subject==='science')throw new MaterialError('network_failed');
          }
          if(index)values.push(PackIndex.parse(index));
        }
        if(input?.refresh)await manager.checkUpdates();
        return values;
      }
      case 'prepare':return manager.prepare(input.selection,input.kinds);
      case 'prepareFile':if(!FILES.includes(input.kind))throw new MaterialError('invalid_selection');return manager.prepareFile(input.packId,input.language,input.kind);
      case 'start':return manager.start();
      case 'pause':await manager.pause(input?.cancel);return null;
      case 'resume':return manager.resumePreview();
      case 'progress':return manager.progress();
      case 'saved':return summary();
      case 'inspect':return {id:input.id,...await manager.inspect(input.id)};
      case 'remove':await store.remove(scope,input.id);return null;
      case 'read':return store.read(scope,input.id,input.hash);
      case 'open':{
        const status=await store.inspect(scope,input.id),m:SavedMaterial|null=status.saved;
        if(!m||m.kind==='file')throw new MaterialError('partial');
        const inventory=OfflinePack.parse(await store.json(scope,'inventories',m.revision));
        if(!inventory.materials.some(v=>v.id===m.id&&v.document===m.document&&v.revision===m.revision))throw new MaterialError('integrity_failed');
        const detail=PackDetail.parse(JSON.parse(new TextDecoder().decode(await store.read(scope,m.id,m.document))));
        return {detail,inventory,material:m};
      }
      case 'persist':return persist();
      case 'session':throw new MaterialError('access_denied'); // only the bounded account hook may call applySession
      default:throw new MaterialError('invalid_operation');
    }
  };
  return handle;
}
