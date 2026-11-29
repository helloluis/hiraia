import { boundedSessionHook } from './session-boundary';
import { lockOfflineAccount } from './session-state';
import { browserClient } from './client';
export const offlineSessionEvent=boundedSessionHook({
  lock:lockOfflineAccount,
  apply:async(event,userId,stillCurrent)=>{
    if(typeof window==='undefined')return false;
    if(window.talaOffline){
      const result=await window.talaOffline.invoke('session',{event,userId});return stillCurrent()&&result;
    }
    return (await browserClient()).applySession(event,userId,stillCurrent);
  },
});
