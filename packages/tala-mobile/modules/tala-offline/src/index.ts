import {requireOptionalNativeModule} from 'expo';
interface OfflineNative {
  open(token:string|null,language:'en'|'fil'):Promise<void>;
  lock():void;
}
const native=()=>requireOptionalNativeModule<OfflineNative>('TalaOffline');
export function lockOfflineMaterials(){native()?.lock();}
export async function openOfflineMaterials(token:string|null,language:'en'|'fil'){
  const module=native();if(!module)throw new Error('offline_native_unavailable');
  await module.open(token,language);
}
