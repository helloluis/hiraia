'use strict';
const {contextBridge,ipcRenderer}=require('electron');
const LOCAL=location.protocol==='tala-offline:'&&location.hostname==='app';
const ACTIONS=new Set(['identity','catalogue','prepare','prepareFile','start','pause','resume','progress','saved','inspect','session',...(LOCAL?['open','read','remove','persist']:[])]);
contextBridge.exposeInMainWorld('talaOffline',Object.freeze({
  async invoke(action,input){
    if(!ACTIONS.has(action))throw new Error('invalid_operation');
    const result=await ipcRenderer.invoke('tala-offline:invoke',action,input);
    if(!result.ok){const error=new Error(result.code);error.code=result.code;throw error;}
    return result.value;
  },
  subscribe(callback){
    if(typeof callback!=='function')throw new Error('invalid_listener');
    const listener=(_event,value)=>callback(value);ipcRenderer.on('tala-offline:progress',listener);
    return()=>ipcRenderer.removeListener('tala-offline:progress',listener);
  },
  async exportFile(id){if(!LOCAL)throw new Error('access_denied');const r=await ipcRenderer.invoke('tala-offline:export',id);if(!r.ok)throw new Error(r.code);return r.value;},
  async openLibrary(id){const r=await ipcRenderer.invoke('tala-offline:library',id);if(!r.ok)throw new Error(r.code);},
  openOnline:()=>ipcRenderer.invoke('tala-offline:online'),
}));
