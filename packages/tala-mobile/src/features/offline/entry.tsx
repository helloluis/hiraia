import {createRoot} from 'react-dom/client';
import {LangProvider} from '../../../../tala-web/src/i18n';
import {OfflineMaterials} from '../../../../tala-web/src/features/offline/OfflineMaterials';
import {themeCss} from '../../../../tala-web/src/theme/css';
import {offlineFil} from '../../../../tala-web/src/i18n/parts/offline.fil';
import {androidClient} from './bridge-client';
const style=document.createElement('style');style.textContent=themeCss();document.head.append(style);
void androidClient().then(({client,language})=>{
  window.talaOffline=client;
  createRoot(document.getElementById('app')!).render(<LangProvider initial={language}><OfflineMaterials nativeLocal/></LangProvider>);
}).catch(()=>{document.getElementById('app')!.textContent=offlineFil['offline.storageUnavailable'];});
