'use client';
import {createContext,useContext,useEffect,useState,type ReactNode} from 'react';
import {useT} from '@/i18n';
import {useOfflineClient,StateLabel} from './ui';
import type {LocalSummary} from './api';
const Context=createContext<{summary:LocalSummary|null;failed:boolean}>({summary:null,failed:false});
export function LibrarySavedState({children}:{children:ReactNode}){
  const {client,epoch,accountEpoch,error}=useOfflineClient(),[summary,setSummary]=useState<LocalSummary|null>(null),[failed,setFailed]=useState(false);
  useEffect(()=>{let alive=true;setSummary(null);setFailed(false);
    if(client)void client.invoke('saved',undefined).then(v=>{if(alive)setSummary(v);}).catch(()=>{if(alive)setFailed(true);});
    return()=>{alive=false;};
  },[client,epoch,accountEpoch]);
  return <Context.Provider value={{summary,failed:failed||!!error}}>{children}</Context.Provider>;
}
export function PackSavedBadge({packId,language}:{packId:string;language:'en'|'fil'}){
  const {t}=useT(),{summary,failed}=useContext(Context);
  if(failed)return <StateLabel state="failed"/>;
  if(!summary)return <span className="text-small" role="status">{t('common.loading')}</span>;
  const materials=summary.materials.filter(m=>['plan','guide','slides'].some(kind=>m.id===`pack:${packId}:${language}:${kind}`));
  const state=materials.some(m=>m.state==='update-available')?'update-available':materials.length===3&&materials.every(m=>m.saved)?'saved':materials.length?'partial':'online-only';
  return <StateLabel state={state}/>;
}
