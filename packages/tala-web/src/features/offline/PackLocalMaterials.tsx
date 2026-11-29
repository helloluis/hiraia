'use client';
import {useEffect,useRef,useState} from 'react';
import type {PackDetail} from '@hiraia/tala-core/contracts';
import {useSession} from '@/data/session';
import {useT} from '@/i18n';
import {useOfflineT} from './copy';
import {useOfflineClient,StateLabel,TransferStatus,errorCopy} from './ui';
import {offlineSessionEvent} from './session';
import {registerOfflineRuntime} from './runtime-worker';
import {OpenSaved} from './OpenSaved';

export function PackLocalMaterials({detail,initial='plan'}:{detail:PackDetail;initial?:'plan'|'guide'|'slides'}){
  const {t}=useT(),o=useOfflineT(),{user}=useSession(),{client,status,epoch,accountEpoch,error,setError}=useOfflineClient();
  const [states,setStates]=useState<Record<string,string>>({}),[open,setOpen]=useState<string|null>(null),[busy,setBusy]=useState(false);
  const attempted=useRef('');
  const [inspection,setInspection]=useState(0);
  const id=(kind:string)=>`pack:${detail.content.packId}:${detail.language}:${kind}`;
  useEffect(()=>{
    if(!client||status?.state==='downloading')return;let alive=true;
    Promise.all((['plan','guide','slides'] as const).map(async k=>[k,(await client.invoke('inspect',{id:id(k)})).state] as const)).then(p=>{if(alive)setStates(Object.fromEntries(p));}).catch(e=>{if(alive)setError(errorCopy(e));});
    return()=>{alive=false;};
  },[client,detail.content.packId,detail.language,epoch,status?.state,inspection]);
  const activate=async(kind:'plan'|'guide'|'slides',update=false)=>{
    if(!client||busy)return;setBusy(true);setError(null);
    try{
      const identity=await client.invoke('identity',undefined);
      if(user&&!identity.account)await offlineSessionEvent('verified',user.id);
      const current=await client.invoke('inspect',{id:id(kind)});
      if(!current.saved||update){
        // This pack's plans, guide and slides share their real document/images/
        // fonts. Saving that set is explicit here; no other pack is prefetched.
        if(!window.talaOffline)await registerOfflineRuntime();
        await client.invoke('prepare',{selection:[{packId:detail.content.packId,language:detail.language}]});
        const done=await client.invoke('start',undefined);
        if(done.state!=='saved')return;
      }
      if(window.talaOffline){await window.talaOffline.openLibrary(id(kind));return;}
      setOpen(id(kind));
    }catch(e){setError(errorCopy(e));}finally{
      // An already-saved open performs no transfer and emits no completion event.
      // Recheck the current account's files after activation, rather than keeping
      // the initial (possibly locked) inspection on the hosted Library cards.
      setInspection(n=>n+1);setBusy(false);
    }
  };
  useEffect(()=>{
    if(!client)return;const key=`${detail.content.packId}:${detail.language}:${user?.id??'public'}:${initial}`;
    if(attempted.current===key)return;attempted.current=key;void activate(initial);
  },[client,detail.content.packId,detail.language,user?.id,initial]);
  useEffect(()=>{setOpen(null);},[accountEpoch]);
  return <section className="flex flex-col gap-4" data-pack-local-materials>
    <p className="text-small text-forestMuted">{o('offline.includes')}</p>
    <div className="grid gap-3 wide:grid-cols-3">{(['plan','guide','slides'] as const).map(kind=><div key={kind} className="flex flex-col gap-2 rounded-lg border border-hairline bg-white p-3">
      <h2 className="font-semibold">{t(kind==='plan'?'pk.tab.lessons':kind==='guide'?'pk.tab.guide':'pk.tab.slides')}</h2><StateLabel state={busy&&status?.state==='downloading'?'downloading':states[kind]??'online-only'}/>
      <button className="min-h-touch rounded bg-forest px-4 text-cream" disabled={busy||status?.state==='downloading'} onClick={()=>void activate(kind)}>{o(states[kind]==='saved'||states[kind]==='update-available'?'offline.open':'offline.saveOpen')}</button>
    </div>)}</div>
    {error&&<p role="alert" className="rounded border border-brick p-3 text-brick">{o(error)}</p>}
    {client&&<TransferStatus client={client} status={status}/>}
    <div className="flex flex-wrap gap-3"><button className="min-h-touch rounded border px-4" disabled={busy||status?.state==='downloading'} onClick={()=>void activate(initial,true)}>{o(error?'offline.retry':'offline.checkUpdates')}</button><a href="/offline/" className="inline-flex min-h-touch items-center rounded border px-4" onClick={e=>{if(window.talaOffline){e.preventDefault();void window.talaOffline.openLibrary();}}}>{o('offline.savedLibrary')}</a></div>
    <p className="text-small">{o('offline.updateHelp')}</p>
    {open&&client&&<OpenSaved key={open} id={open} client={client}/>}
  </section>;
}
