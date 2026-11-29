export interface Asset { sha256: string; bytes: number }
export interface SavedMaterial {
  schema: 1; id: string; revision: string; kind: 'plan'|'guide'|'slides'|'file';
  language: 'en'|'fil'; title: string; document: string; assets: Asset[];
}
export interface MaterialStore {
  list(scope:string):Promise<SavedMaterial[]>;
  inspect(scope:string,id:string):Promise<{state:string;saved:SavedMaterial|null;pending:SavedMaterial|null;validAssets:number;totalAssets:number;logicalBytes:number;partialBytes:number}>;
  json(scope: string, bucket: string, id: string, value?: unknown): Promise<any>;
  plan(scope: string, value: SavedMaterial): Promise<unknown>;
  valid(scope: string, value: Asset): Promise<boolean>;
  scan(scope: string, value: Asset, partial?: boolean): Promise<{ bytes: number; valid: boolean }>;
  commit(scope: string, id: string): Promise<unknown>;
  download(scope: string, asset: Asset, source: (p: { offset: number; signal?: AbortSignal }) => Promise<{ offset: number; chunks: AsyncIterable<Uint8Array>|Iterable<Uint8Array> }>, options?: { signal?: AbortSignal; onProgress?: (p: { bytes: number; total: number; reused: boolean }) => void }): Promise<unknown>;
}
export interface BatchSelection { packId: string; language: 'en'|'fil' }
export interface BatchPreview { selection:Array<BatchSelection&{title:string}>; languageEditions: number; materials: number; uniqueFiles: number; logicalBytes: number; remainingBytes: number }
export interface BatchStatus { state: 'downloading'|'saved'|'failed'|'paused'|'cancelled'; bytes: number; totalBytes: number; savedMaterials: number; totalMaterials: number; failed: Array<{ asset: string|null; code: string }> }
export class MaterialDownloads {
  constructor(options: { store: MaterialStore; scope: () => string; fetch: (path: string, options?: { signal?: AbortSignal }) => Promise<any>; validatePack: (value: unknown) => any; notify?: (state: BatchStatus) => void });
  inventory(packId: string, language: 'en'|'fil'): Promise<any>;
  prepare(selection: BatchSelection[], kinds?: Array<'plan'|'guide'|'slides'>): Promise<BatchPreview>;
  prepareFile(packId: string, language: 'en'|'fil', kind: string): Promise<BatchPreview>;
  start(): Promise<BatchStatus>;
  snapshot(): BatchStatus|null;
  progress():Promise<BatchStatus|null>;
  inspect(id:string):ReturnType<MaterialStore['inspect']>;
  checkUpdates():Promise<void>;
  pause(cancel?: boolean): Promise<void>;
  revoke(): void;
  resumePreview(): Promise<BatchPreview>;
  busy(): boolean;
}
