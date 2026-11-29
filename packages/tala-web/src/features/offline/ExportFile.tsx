'use client';
import {useEffect,useState} from 'react';
import type {PackLang,PackFileKind} from '@hiraia/tala-core/contracts';
import {Icon} from '@/components/icons';
import type {OfflineClient} from './api';
import {useOfflineT,type OfflineKey} from './copy';
import {StateLabel,byteLabel,errorCopy} from './ui';
async function saveCopy(client:OfflineClient,id:string){
  if(window.talaOffline){await window.talaOffline.exportFile(id);return;}
  const current=await client.invoke('inspect',{id}),m=current.saved;
  if(!m||m.kind!=='file'||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,180}\.(pdf|pptx)$/.test(m.title))throw new Error('partial');
  const data=await client.invoke('read',{id,hash:m.document});
  const url=URL.createObjectURL(new Blob([new Uint8Array(data)],{type:m.title.endsWith('.pptx')?'application/vnd.openxmlformats-officedocument.presentationml.presentation':'application/pdf'}));
  const a=document.createElement('a');a.href=url;a.download=m.title;a.rel='noopener';a.click();
  // The browser owns its Save UI; this is not an external-file completion claim.
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}
export function SavedFileCopy({client,id}:{client:OfflineClient;id:string}){
  const o=useOfflineT(),[error,setError]=useState<OfflineKey|null>(null),[busy,setBusy]=useState(false);
  const save=async()=>{setError(null);setBusy(true);try{await saveCopy(client,id);}catch(e){setError(errorCopy(e));}finally{setBusy(false);}};
  return <><button className="min-h-touch rounded border px-4" disabled={busy} onClick={()=>void save()}>{o('offline.exportCopy')}</button>{error&&<p role="alert">{o(error)}</p>}</>;
}
export function ExportFile({client,packId,language,kind,bytes,epoch=0}:{client:OfflineClient;packId:string;language:PackLang;kind:PackFileKind;bytes:number;epoch?:number}){
  const o=useOfflineT(),id=`pack:${packId}:${language}:file:${kind}`;
  const [state,setState]=useState('online-only'),[error,setError]=useState<OfflineKey|null>(null),[busy,setBusy]=useState(false);
  useEffect(()=>{let live=true;client.invoke('inspect',{id}).then(s=>{if(live)setState(s.state);}).catch(e=>{if(live)setError(errorCopy(e));});return()=>{live=false;};},[client,id,epoch]);
  const save=async()=>{
    setBusy(true);setError(null);
    try{await client.invoke('prepareFile',{packId,language,kind});setState('downloading');const r=await client.invoke('start',undefined);setState(r.state==='saved'?'saved':r.state);}
    catch(e){setState('failed');setError(errorCopy(e));}finally{setBusy(false);}
  };
  const exportCopy=async()=>{
    setError(null);
    try{
      await saveCopy(client,id);
    }catch(e){setError(errorCopy(e));}
  };
  return <div className="flex flex-col gap-2 rounded border border-hairline bg-white p-3" data-offline-export={kind}>
    <StateLabel state={state}/><p className="text-small">{byteLabel(bytes)}</p>
    {state!=='saved'?<button type="button" className="inline-flex min-h-touch items-center gap-2 rounded bg-forest px-4 text-cream" disabled={busy} onClick={()=>void save()}><Icon name="download" size={18}/>{o(kind==='slides'?'offline.pptx':'offline.pdf')}</button>:<><p className="text-small">{o('offline.exportSaved')}</p><button type="button" className="min-h-touch rounded border px-4" onClick={()=>void exportCopy()}>{o('offline.exportCopy')}</button></>}
    {error&&<p role="alert" className="text-brick">{o(error)}</p>}
  </div>;
}
