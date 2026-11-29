/** In-memory permission boundary shared by the account hook and the reader. */
let account='public';
const callbacks=new Set<()=>void>();
const LOCK='tala.offline.locked';
export const offlineScope=()=>account;
export function subscribeOfflineAccount(fn:()=>void){callbacks.add(fn);return()=>{callbacks.delete(fn);};}
export function lockOfflineAccount(){
  account='public';
  try{localStorage.setItem(LOCK,'1');}catch{/* A blocked marker always fails closed on restore. */}
  for(const fn of callbacks)try{fn();}catch{/* Local views must not break sign-out. */}
}
export function restoreAllowed(){try{return localStorage.getItem(LOCK)==='0';}catch{return false;}}
export function acceptOfflineAccount(id:string){
  // If even this small local state cannot be kept, require a new online sign-in.
  localStorage.setItem(LOCK,'0'); account=id; for(const fn of callbacks)try{fn();}catch{/* Access remains scoped. */}
}
