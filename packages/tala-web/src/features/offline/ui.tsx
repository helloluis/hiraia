'use client';
import {useEffect,useState} from 'react';
import {Icon} from '@/components/icons';
import {useOfflineT,type OfflineKey} from './copy';
import {offlineClient} from './client';
import type {OfflineClient,BatchStatus} from './api';
export const byteLabel=(n:number)=>n<1024?`${n} B`:n<1048576?`${(n/1024).toFixed(1)} KiB`:`${(n/1048576).toFixed(1)} MiB`;
export const errorCopy=(e:unknown):OfflineKey=>{
  const code=(e as {code?:string})?.code??(e instanceof Error?e.message:'');
  if(code.includes('access_denied'))return 'offline.accountLocked';
  if(code.includes('storage_full'))return 'offline.storageFull';
  if(code.includes('storage_unavailable'))return 'offline.storageUnavailable';
  if(code.includes('integrity')||code.includes('partial'))return 'offline.integrityFailed';
  if(code.includes('existing_file'))return 'offline.exportHelp';
  return 'offline.networkFailed';
};
const STATES:Record<string,OfflineKey>={'online-only':'offline.onlineOnly',downloading:'offline.downloading',saved:'offline.saved',failed:'offline.failed',partial:'offline.partial','update-available':'offline.updateAvailable',paused:'offline.paused',cancelled:'offline.cancelled'};
export function StateLabel({state}:{state:string}){const o=useOfflineT();return <span className="inline-flex items-center gap-2 text-small font-medium" data-local-state={state}><Icon name={state==='saved'?'checkCircle':state==='failed'?'alert':state==='downloading'?'download':'info'} size={18}/>{o(STATES[state]??'offline.onlineOnly')}</span>;}
export function TransferStatus({status,client}:{status:BatchStatus|null;client:OfflineClient}){
  const o=useOfflineT();if(!status)return null;
  const pause=async(cancel=false)=>{await client.invoke('pause',{cancel});};
  return <div aria-live="polite" className="flex flex-col gap-2 rounded border border-hairline p-3">
    <StateLabel state={status.state}/><p>{o('offline.progress',{done:status.bytes.toLocaleString(),total:status.totalBytes.toLocaleString()})}</p>
    <progress aria-label={o('offline.downloading')} value={status.bytes} max={status.totalBytes||1} className="h-3 w-full accent-forest"/>
    {status.failed.map((f,i)=><p key={i} className="text-brick">{o(errorCopy({code:f.code}))}</p>)}
    {status.state==='downloading'&&<div className="flex flex-wrap gap-2"><button className="min-h-touch rounded border px-4" onClick={()=>void pause()}>{o('offline.pause')}</button><button className="min-h-touch rounded border px-4" onClick={()=>void pause(true)}>{o('offline.cancel')}</button></div>}
  </div>;
}
export function useOfflineClient(){
  const [client,setClient]=useState<OfflineClient|null>(null),[status,setStatus]=useState<BatchStatus|null>(null),[error,setError]=useState<OfflineKey|null>(null),[epoch,setEpoch]=useState(0),[accountEpoch,setAccountEpoch]=useState(0);
  useEffect(()=>{
    let alive=true,off=()=>{},revision=0;
    const timer=setTimeout(()=>{if(alive)setError('offline.storageUnavailable');},5000);
    offlineClient().then(c=>{
      if(!alive)return;clearTimeout(timer);setClient(c);setError(null);
      const restoreProgress=()=>{
        const own=revision;
        void c.invoke('progress',undefined).then(s=>{if(alive&&own===revision)setStatus(s);})
          .catch(e=>{if(alive&&own===revision)setError(errorCopy(e));});
      };
      off=c.subscribe(s=>{
        if(!alive)return;++revision;setStatus(s);setEpoch(n=>n+1);
        if(!s){setError(null);setAccountEpoch(n=>n+1);restoreProgress();}
      });
      restoreProgress();
    }).catch(e=>{clearTimeout(timer);if(alive)setError(errorCopy(e));});
    return()=>{alive=false;clearTimeout(timer);off();};
  },[]);
  return {client,status,epoch,accountEpoch,error,setError};
}
