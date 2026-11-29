import type { PackDetail, PackIndex } from '@hiraia/tala-core/contracts';
import type { OfflinePack } from '../../../../tala-core/src/contracts/offline';
import type { SavedMaterial, BatchPreview, BatchStatus, BatchSelection } from './shared/downloads.cjs';
export type { SavedMaterial, BatchPreview, BatchStatus, BatchSelection };
export interface LocalMaterial {
  id: string; state: string; saved: SavedMaterial|null; pending: SavedMaterial|null;
  validAssets: number; totalAssets: number; logicalBytes: number; partialBytes: number;
}
export interface LocalSummary {
  materials: LocalMaterial[]; complete: number; partial: number; files: number;
  logicalBytes: number; partialBytes: number; availableBytes: number|null;
  storage: 'device'|'browser'; persistence: boolean|null;
}
export interface LocalOpen { detail: PackDetail; inventory: OfflinePack; material: SavedMaterial }
export interface OfflineActions {
  identity: {input: undefined; output: {account: boolean}};
  catalogue: {input: {refresh?: boolean}; output: PackIndex[]};
  prepare: {input: {selection: BatchSelection[]; kinds?: Array<'plan'|'guide'|'slides'>}; output: BatchPreview};
  prepareFile: {input: {packId:string;language:'en'|'fil';kind:string};output:BatchPreview};
  start: {input:undefined;output:BatchStatus};
  pause: {input:{cancel?:boolean};output:null};
  resume: {input:undefined;output:BatchPreview};
  progress: {input:undefined;output:BatchStatus|null};
  saved: {input:undefined;output:LocalSummary};
  inspect: {input:{id:string};output:LocalMaterial};
  open: {input:{id:string};output:LocalOpen};
  read: {input:{id:string;hash:string};output:Uint8Array};
  remove: {input:{id:string};output:null};
  persist: {input:undefined;output:boolean};
  session: {input:{event:'verified'|'lock';userId?:string};output:boolean};
}
export interface OfflineClient {
  invoke<K extends keyof OfflineActions>(action:K,input:OfflineActions[K]['input']):Promise<OfflineActions[K]['output']>;
  subscribe(fn:(status:BatchStatus|null)=>void):()=>void;
}
declare global { interface Window { talaOffline?: OfflineClient & { exportFile(id:string):Promise<boolean>; openLibrary(id?:string):Promise<void>; openOnline():Promise<void> }; } }
