import type { OfflineClient } from './api';
import { createBrowserClient } from './browser-client';
import {MaterialError} from './shared/errors.cjs';
let browser:ReturnType<typeof createBrowserClient>|null=null;
export const browserClient=()=>browser??(browser=createBrowserClient().catch(error=>{browser=null;throw error instanceof MaterialError?error:new MaterialError('storage_unavailable');}));
export async function offlineClient():Promise<OfflineClient>{
  if(typeof window!=='undefined'&&window.talaOffline)return window.talaOffline;
  return (await browserClient()).client;
}
