import {createRoot} from 'react-dom/client';
import {useEffect,useState} from 'react';
import {LangProvider,useT} from '../../../tala-web/src/i18n';
import {OfflineMaterials} from '../../../tala-web/src/features/offline/OfflineMaterials';
import {OpenSaved} from '../../../tala-web/src/features/offline/OpenSaved';
import {useOfflineClient} from '../../../tala-web/src/features/offline/ui';
import {themeCss} from '../../../tala-web/src/theme/css';
const theme=document.createElement('style');theme.textContent=themeCss();document.head.append(theme);
if(!window.talaOffline)throw new Error('offline_bridge_unavailable');
function requestedFromHash(){
  try{const value=decodeURIComponent(location.hash.slice(1));return /^pack:(sci26|math26)-g(3|4|5|6|7|8|9|10)-t[1-3]-w\d{2}:(en|fil):(plan|guide|slides)$/.test(value)?value:null;}catch{return null;}
}
function ReaderEntry(){
  const {t}=useT(),{client}=useOfflineClient();
  const [requested,setRequested]=useState(requestedFromHash);
  useEffect(()=>{const changed=()=>setRequested(requestedFromHash());window.addEventListener('hashchange',changed);return()=>window.removeEventListener('hashchange',changed);},[]);
  if(!requested)return <OfflineMaterials nativeLocal/>;
  if(!client)return <p role="status">{t('common.loading')}</p>;
  return <OpenSaved key={requested} client={client} id={requested} onClose={()=>{history.replaceState(null,'','/');setRequested(null);}}/>;
}
createRoot(document.getElementById('app')!).render(<LangProvider><ReaderEntry/></LangProvider>);
