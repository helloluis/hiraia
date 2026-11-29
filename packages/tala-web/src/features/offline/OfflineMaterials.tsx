'use client';
import {useEffect,useMemo,useState} from 'react';
import type {PackIndex,PackLang,PackSubject} from '@hiraia/tala-core/contracts';
import {availableEditions,selectEditions} from '../../../../tala-core/src/contracts/offline';
import {useT} from '@/i18n';
import {LanguageSwitch} from '@/features/auth/LanguageSwitch';
import {useOfflineT,type OfflineKey} from './copy';
import {useOfflineClient,TransferStatus,StateLabel,byteLabel,errorCopy} from './ui';
import {OpenSaved} from './OpenSaved';
import {SavedFileCopy} from './ExportFile';
import {registerOfflineRuntime} from './runtime-worker';
import type {BatchPreview,LocalSummary} from './api';

export function OfflineMaterials({nativeLocal=false}:{nativeLocal?:boolean}={}){
  const [nativeRemote,setNativeRemote]=useState<boolean|null>(null),[failed,setFailed]=useState(false);
  const o=useOfflineT();
  useEffect(()=>{
    const remote=Boolean(window.talaOffline)&&!nativeLocal;
    setNativeRemote(remote);
    if(remote)void window.talaOffline!.openLibrary().catch(()=>setFailed(true));
  },[nativeLocal]);
  // A hosted page never renders saved native bytes. This route remains the
  // browser's offline entry, while Electron hands it to its isolated window.
  if(nativeRemote===null)return null;
  if(nativeRemote)return <main className="p-4"><button className="min-h-touch rounded border px-4" onClick={()=>void window.talaOffline!.openLibrary().catch(()=>setFailed(true))}>{o('offline.savedLibrary')}</button>{failed&&<p role="alert">{o('offline.storageUnavailable')}</p>}</main>;
  return <LocalMaterials/>;
}
function LocalMaterials(){
  const {t}=useT(),o=useOfflineT(),{client,status,epoch,accountEpoch,error,setError}=useOfflineClient();
  const [indexes,setIndexes]=useState<PackIndex[]>([]),[summary,setSummary]=useState<LocalSummary|null>(null),[preview,setPreview]=useState<BatchPreview|null>(null);
  const [grade,setGrade]=useState(''),[term,setTerm]=useState(''),[subject,setSubject]=useState(''),[language,setLanguage]=useState('');
  const [open,setOpen]=useState<string|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState<OfflineKey|null>(null);
  const [savingEdition,setSavingEdition]=useState<string|null>(null);
  const selected=useMemo(()=>selectEditions(indexes,{grade:grade||undefined,term:term?Number(term):undefined,subject:subject as PackSubject||undefined,language:language as PackLang||undefined}),[indexes,grade,term,subject,language]);
  const editions=useMemo(()=>availableEditions(indexes),[indexes]);
  useEffect(()=>{setPreview(null);},[grade,term,subject,language]);
  useEffect(()=>{
    if(!client)return;let alive=true;
    setIndexes([]);setSummary(null);
    client.invoke('catalogue',{}).then(a=>{if(alive)setIndexes(a);}).catch(e=>{if(alive)setError(errorCopy(e));});
    client.invoke('saved',undefined).then(b=>{if(alive)setSummary(b);}).catch(e=>{if(alive)setError(errorCopy(e));});
    return()=>{alive=false;};
  },[client,accountEpoch]);
  useEffect(()=>{
    if(!client)return;let alive=true;
    if(!status||status.state!=='downloading')client.invoke('saved',undefined).then(s=>{if(alive)setSummary(s);}).catch(e=>{if(alive)setError(errorCopy(e));});
    if(!status)setOpen(null);
    return()=>{alive=false;};
  },[client,epoch,status?.state]);
  const run=async(fn:()=>Promise<void>)=>{setError(null);setBusy(true);try{await fn();}catch(e){setError(errorCopy(e));}finally{setBusy(false);}};
  const prepare=()=>run(async()=>{if(!client)return;setPreview(await client.invoke('prepare',{selection:selected.map(p=>({packId:p.packId,language:p.language}))}));});
  const start=()=>run(async()=>{
    if(!client)return;
    if(!window.talaOffline)await registerOfflineRuntime();
    await client.invoke('start',undefined);setPreview(null);setSummary(await client.invoke('saved',undefined));
  });
  const saveAndOpen=(packId:string,edition:PackLang,kind:'plan'|'guide'|'slides')=>run(async()=>{
    if(!client)return;
    const id=`pack:${packId}:${edition}:${kind}`;
    const saved=await client.invoke('inspect',{id});
    if(saved.saved){setOpen(id);return;}
    setSavingEdition(`${packId}:${edition}`);
    try {
      await client.invoke('prepare',{selection:[{packId,language:edition}]});
      if(!window.talaOffline)await registerOfflineRuntime();
      await client.invoke('start',undefined);
      setSummary(await client.invoke('saved',undefined));
      if((await client.invoke('inspect',{id})).saved)setOpen(id);
    } finally {setSavingEdition(null);}
  });
  const filters=[
    {label:'offline.grade' as const,value:grade,set:setGrade,values:[...new Set(editions.map(p=>p.grade))].sort((a,b)=>+a-+b)},
    {label:'offline.term' as const,value:term,set:setTerm,values:[...new Set(editions.map(p=>String(p.term)))].sort()},
    {label:'offline.subject' as const,value:subject,set:setSubject,values:[...new Set(editions.map(p=>p.subject))]},
    {label:'offline.language' as const,value:language,set:setLanguage,values:[...new Set(editions.map(p=>p.language))]},
  ];
  if(open&&client)return <OpenSaved key={open} client={client} id={open} onClose={()=>setOpen(null)}/>;
  return <main className="mx-auto flex max-w-[80rem] flex-col gap-6 p-4 wide:p-8" data-offline-materials aria-busy={busy}>
    <header className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-hero">{o('offline.title')}</h1><LanguageSwitch/></header>
    <p>{o('offline.aiOnline')}</p>
    <div className="flex flex-wrap gap-3"><button className="min-h-touch rounded border px-4" onClick={()=>{if(window.talaOffline)void window.talaOffline.openOnline();else window.location.assign('/library');}}>{t('lib.back')}</button><button className="min-h-touch rounded border px-4" onClick={()=>{if(window.talaOffline)void window.talaOffline.openOnline();else window.location.assign('/sign-in');}}>{t('auth.signIn')}</button></div>
    {error&&<p role="alert" className="rounded border border-brick p-3 text-brick">{o(error)}</p>}
    {notice&&<p role="status">{o(notice)}</p>}
    {summary&&<section className="flex flex-col gap-3 rounded-lg border border-hairline bg-white p-4" data-offline-counts>
      <h2 className="text-title">{o('offline.inventory',{saved:summary.complete,partial:summary.partial,available:editions.length})}</h2>
      <p>{o('offline.bytes',{bytes:byteLabel(summary.logicalBytes)})}</p><p className="text-small">{o('offline.coverage')}</p>
      <p className="text-small">{o('offline.runtime')}</p>
      <p>{summary.availableBytes===null?o('offline.storageUnknown'):o(summary.storage==='device'?'offline.freeSpace':'offline.browserSpace',{bytes:byteLabel(summary.availableBytes)})}</p>
      {summary.storage==='browser'&&<><p className="text-small">{o('offline.browserLimit')}</p><button className="min-h-touch self-start rounded border px-4" onClick={()=>void run(async()=>{setNotice(await client!.invoke('persist',undefined)?'offline.persistGranted':'offline.persistNotGranted');})}>{o('offline.persist')}</button></>}
    </section>}
    <section className="flex flex-col gap-4 rounded-lg border border-hairline p-4">
      <div className="grid grid-cols-2 gap-3 wide:grid-cols-4">{filters.map(f=><label key={f.label} className="flex min-w-0 flex-col gap-1"><span className="font-medium">{o(f.label)}</span><select aria-label={o(f.label)} className="min-h-touch min-w-0 rounded border border-hairline bg-white px-3" value={f.value} onChange={e=>f.set(e.target.value)} disabled={busy}><option value="">{o('offline.all')}</option>{f.values.map(v=><option key={v} value={v}>{v==='en'?t('lib.pack.english'):v==='fil'?t('lib.pack.filipino'):v==='science'?'Science':v==='mathematics'?'Mathematics':v}</option>)}</select></label>)}</div>
      <p>{o('offline.selection',{count:selected.length})}</p><p className="text-small">{o('offline.includes')}</p>
      <button className="min-h-touch self-start rounded border px-4" disabled={!client||busy||!selected.length||status?.state==='downloading'} onClick={()=>void prepare()}>{o('offline.downloadSelection')}</button>
      {preview&&<div className="flex flex-col gap-3 rounded bg-white p-4" data-batch-preview><p>{o('offline.estimate',{transfer:byteLabel(preview.remainingBytes),storage:byteLabel(preview.logicalBytes)})}</p><ul className="max-h-52 overflow-auto text-small">{preview.selection.map(p=><li key={`${p.packId}:${p.language}`}>{p.title} · {p.language.toUpperCase()}</li>)}</ul><button className="min-h-touch self-start rounded bg-forest px-4 text-cream" disabled={busy} onClick={()=>void start()}>{o('offline.downloadSelection')}</button></div>}
      {client&&<TransferStatus status={status} client={client}/>}
      {client&&status&&['paused','failed','cancelled'].includes(status.state)&&<button className="min-h-touch self-start rounded border px-4" disabled={busy} onClick={()=>void run(async()=>{setPreview(await client.invoke('resume',undefined));})}>{o(status.state==='paused'?'offline.resume':'offline.retry')}</button>}
      <button className="min-h-touch self-start rounded border px-4" disabled={busy||status?.state==='downloading'} onClick={()=>void run(async()=>{if(client){setIndexes(await client.invoke('catalogue',{refresh:true}));setSummary(await client.invoke('saved',undefined));setPreview(null);}})}>{o('offline.checkUpdates')}</button>
    </section>
    <section className="flex flex-col gap-3" data-available-offline-materials>
      <h2 className="text-headline">{t('lib.title')}</h2>
      <ul className="grid gap-3 wide:grid-cols-2">{selected.map(p=><li key={p.id} className="flex flex-col gap-3 rounded-lg border border-hairline bg-white p-4" data-offline-edition={p.id}>
        <h3 className="font-semibold break-words">{p.title}</h3>
        <p className="text-small">{t('lib.grade',{grade:p.grade})} · {o('offline.term')} {p.term} · {t('lib.week',{week:p.week})} · {p.language.toUpperCase()}</p>
        {p.status!=='approved'&&<p className="text-small text-brick">{t(p.status==='needs_work'?'pk.status.fix':p.subject==='mathematics'?'pk.status.pilot':'pk.status.draft')}</p>}
        <div className="grid gap-2">{(['plan','guide','slides'] as const).map(kind=>{
          const local=summary?.materials.find(m=>m.id===`pack:${p.packId}:${p.language}:${kind}`);
          const state=savingEdition===p.id&&status?.state==='downloading'?'downloading':local?.state??'online-only';
          return <button key={kind} type="button" className="flex min-h-touch flex-wrap items-center justify-between gap-2 rounded border px-3 py-2 text-left" disabled={!client||busy||status?.state==='downloading'} onClick={()=>void saveAndOpen(p.packId,p.language,kind)}>
            <span>{t(kind==='plan'?'pk.tab.lessons':kind==='guide'?'pk.tab.guide':'pk.tab.slides')} · {o(local?.saved?'offline.open':'offline.saveOpen')}</span><StateLabel state={state}/>
          </button>;
        })}</div>
      </li>)}</ul>
    </section>
    <section className="flex flex-col gap-3"><h2 className="text-headline">{o('offline.savedLibrary')}</h2>
      {!summary?.materials.length&&<p>{o('offline.empty')}</p>}
      <p className="text-small">{o('offline.removeHelp')} {o('offline.updateHelp')}</p>
      <ul className="grid gap-3 wide:grid-cols-2" data-saved-materials>{summary?.materials.map(m=>{const v=m.saved??m.pending;if(!v)return null;return <li key={m.id} className="flex flex-col gap-2 rounded-lg border border-hairline bg-white p-4"><h3 className="font-semibold break-words">{v.title}</h3><p>{v.kind==='file'?v.title:t(v.kind==='plan'?'pk.tab.lessons':v.kind==='guide'?'pk.tab.guide':'pk.tab.slides')} · {v.language.toUpperCase()}</p><StateLabel state={m.state}/><div className="flex flex-wrap gap-2">{m.saved&&v.kind==='file'&&client&&<SavedFileCopy client={client} id={m.id}/>} {m.saved&&v.kind!=='file'&&<button className="min-h-touch rounded bg-forest px-4 text-cream" onClick={()=>setOpen(m.id)}>{o('offline.open')}</button>}<button className="min-h-touch rounded border px-4" disabled={busy||status?.state==='downloading'} onClick={()=>void run(async()=>{await client!.invoke('remove',{id:m.id});setSummary(await client!.invoke('saved',undefined));})}>{o('offline.remove')}</button></div></li>;})}</ul>
    </section>
  </main>;
}
