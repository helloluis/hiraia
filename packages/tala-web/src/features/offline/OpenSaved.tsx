'use client';
import {useEffect,useState} from 'react';
import {useT} from '@/i18n';
import {PackReader} from './PackReader';
import {ExportFile} from './ExportFile';
import {errorCopy,TransferStatus} from './ui';
import {useOfflineT,type OfflineKey} from './copy';
import type {OfflineClient,LocalOpen,BatchStatus} from './api';

const FONT_NAMES:Record<string,[string,string]>={
  '/fonts/fraunces-semibold.woff2':['Fraunces','600'],
  '/fonts/tala-slide-sans-regular.woff2':['Tala Slide Sans','400'],
  '/fonts/tala-slide-sans-bold.woff2':['Tala Slide Sans','700'],
  '/fonts/tala-slide-serif-bold.woff2':['Tala Slide Serif','700'],
};
export function OpenSaved({client,id,onClose}:{client:OfflineClient;id:string;onClose?:()=>void}){
  const {t}=useT(),o=useOfflineT();
  const [opened,setOpened]=useState<(LocalOpen&{resources:Record<string,string>})|null>(null),[error,setError]=useState<OfflineKey|null>(null),[epoch,setEpoch]=useState(0);
  const [status,setStatus]=useState<BatchStatus|null>(null);
  useEffect(()=>{
    let alive=true;const urls:string[]=[],fonts:FontFace[]=[];
    setOpened(null);setError(null);
    const off=client.subscribe(s=>{setStatus(s);if(!s){alive=false;setOpened(null);setError('offline.accountLocked');for(const u of urls)URL.revokeObjectURL(u);for(const f of fonts)document.fonts.delete(f);}else if(s.state!=='downloading')setEpoch(n=>n+1);});
    (async()=>{
      const value=await client.invoke('open',{id}),resources:Record<string,string>={};
      for(const [name,hash] of Object.entries(value.inventory.resources)){
        if(!alive)return;
        const asset=value.inventory.assets.find(a=>a.sha256===hash);
        if(!asset||!value.material.assets.some(a=>a.sha256===hash))throw new Error('partial');
        const bytes=await client.invoke('read',{id,hash});if(!alive)return;
        const url=URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type:asset.type}));urls.push(url);resources[name]=url;
        const font=FONT_NAMES[name];if(font){const face=new FontFace(font[0],`url(${url})`,{weight:font[1],style:'normal'});await face.load();if(alive){document.fonts.add(face);fonts.push(face);}}
        if(name==='/fonts/fraunces-semibold.woff2'){
          // SlideView's fitted fallback uses these same original bytes. Install
          // it before rendering slides so the fallback never needs a network URL.
          const descriptors:FontFaceDescriptors&{sizeAdjust:string}={weight:'700',sizeAdjust:'93.8%'};
          const face=new FontFace('TalaFit Fraunces',`url(${url})`,descriptors);
          await face.load();if(alive){document.fonts.add(face);fonts.push(face);}
        }
      }
      if(alive)setOpened({...value,resources});
    })().catch(e=>{if(alive)setError(errorCopy(e));});
    return()=>{alive=false;off();for(const u of urls)URL.revokeObjectURL(u);for(const f of fonts)document.fonts.delete(f);};
  },[client,id]);
  if(error)return <p role="alert" className="rounded border border-brick p-4 text-brick">{o(error)}</p>;
  if(!opened)return <p role="status">{t('common.loading')}</p>;
  return <div data-verified-offline-open>
    {onClose&&<button className="min-h-touch rounded border px-4" onClick={onClose}>{t('common.back')}</button>}
    <TransferStatus client={client} status={status}/>
    <div className="my-4 grid gap-3 wide:grid-cols-3">
      {(['plans','guide','slides'] as const).map(kind=>{
        const file=opened.inventory.exports.find(f=>f.kind===kind),asset=opened.inventory.assets.find(a=>a.sha256===file?.asset);
        return file&&asset?<section key={kind}><h2 className="mb-2 font-medium">{t(kind==='plans'?'pk.dl.plans':kind==='guide'?'pk.dl.guide':'pk.dl.slides')}</h2><ExportFile client={client} packId={opened.inventory.packId} language={opened.inventory.language} kind={kind} bytes={asset.bytes} epoch={epoch}/></section>:null;
      })}
    </div>
    <p className="text-small text-forestMuted">{o('offline.exportSeparate')} {o('offline.exportHelp')}</p>
    <PackReader detail={opened.detail} resources={opened.resources} initial={opened.material.kind==='file'?'plan':opened.material.kind}/>
  </div>;
}
