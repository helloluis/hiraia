'use strict';
const {contextBridge,ipcRenderer}=require('electron');
const LOCAL=location.protocol==='tala-offline:'&&location.hostname==='app';
// Initial Mac state is conservative until the validated main-frame snapshot
// arrives. start() only reads this cache; it never waits for an IPC round trip.
if(process.isMainFrame&&(LOCAL||location.origin==='https://tala.hiraia.org')){
  let preferDialog=process.platform==='darwin',revision=-1;
  const accept=value=>{
    if(!value||!Number.isSafeInteger(value.revision)||value.revision<0||typeof value.preferDialog!=='boolean'||value.revision<revision)return;
    revision=value.revision;preferDialog=value.preferDialog;
  };
  ipcRenderer.on('tala-presentation:state',(_event,value)=>accept(value));
  contextBridge.exposeInMainWorld('talaPresentation',Object.freeze({preferDialog:()=>preferDialog}));
  void ipcRenderer.invoke('tala-presentation:state').then(accept,()=>{});
}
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
