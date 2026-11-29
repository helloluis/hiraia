import {OfflineMaterials} from '@/features/offline/OfflineMaterials';
import {RuntimeFonts} from '@/features/offline/RuntimeFonts';
// Public runtime shell only. No cookies, account data, API self-fetch or private
// content may enter this HTML, which the narrow service worker keeps offline.
export const dynamic='force-static';
export default function OfflinePage(){return <div data-tala-offline-entry><RuntimeFonts><OfflineMaterials/></RuntimeFonts></div>;}
