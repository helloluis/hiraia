import {createRoot} from 'react-dom/client';
import {LangProvider} from '../../../tala-web/src/i18n';
import {OfflineMaterials} from '../../../tala-web/src/features/offline/OfflineMaterials';
import {themeCss} from '../../../tala-web/src/theme/css';
const theme=document.createElement('style');theme.textContent=themeCss();document.head.append(theme);
if(!window.talaOffline)throw new Error('offline_bridge_unavailable');
createRoot(document.getElementById('app')!).render(<LangProvider><OfflineMaterials/></LangProvider>);
