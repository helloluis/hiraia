/** Read-only, complete inventories for explicitly saved packs. Existing visibility and
 * verifiedBytes are authoritative; this adds no alternate way to see a draft. */
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PackDetail, PackLang } from '@hiraia/tala-core/contracts';
// The shared export/route registration is supplied as an append-only integration patch.
import { OfflinePack, type OfflineAsset } from '../../../../tala-core/src/contracts/offline';
import { HttpError, type Ctx } from '../../kernel/types';
import { REBUILDING, type PackLibrary } from './library';

const HERE = dirname(fileURLToPath(import.meta.url));
const FONTS = ['fraunces-semibold.woff2', 'tala-slide-sans-regular.woff2', 'tala-slide-sans-bold.woff2', 'tala-slide-serif-bold.woff2'];
const FONT_DIR = resolve(HERE, '../../../../tala-web/public/fonts');
const sha = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');
const unavailable = () => new HttpError('not_found', REBUILDING);
const TYPES = { slides: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  guide: 'application/pdf', plans: 'application/pdf', exercises: 'application/pdf', solutions: 'application/pdf',
  diagrams: 'application/pdf', templates: 'application/pdf' } as const;

// This bounded server memo avoids rebuilding a deck's dependency inventory on
// every asset request. It is unrelated to teachers' retained local files. Every
// request still checks visibility and the current content/review/manifest first.
type Result = { inventory: OfflinePack; readAsset(digest: string, offset?: number): { binary: Uint8Array; contentType: OfflineAsset['type'] } };
type Cached = { result: Result; dependencies: Map<string,string|null>; bytes: number };
const caches = new WeakMap<PackLibrary,Map<string,Cached>>();
const CACHE_ENTRIES = 8, CACHE_BYTES = 64 * 1024 * 1024;
function stamp(file: string): string|null {
  try { const s=statSync(file,{bigint:true}); return s.isFile()?`${s.dev}:${s.ino}:${s.size}:${s.mtimeNs}:${s.ctimeNs}`:null; }
  catch (e) { if ((e as NodeJS.ErrnoException).code==='ENOENT') return null; throw e; }
}
const unchanged=(dependencies: Map<string,string|null>)=>[...dependencies].every(([file,prior])=>stamp(file)===prior);
function freeze<T>(value:T):T {
  if(value&&typeof value==='object'){Object.freeze(value);for(const child of Object.values(value))freeze(child);}
  return value;
}

export function offlinePack(lib: PackLibrary, ctx: Ctx, packId: string, lang: PackLang, fonts = FONT_DIR): Result {
  const entry = lib.entryFor(ctx, packId, lang); // must precede ANY file inspection
  const read = lib.readContent(packId, lang), review = lib.review(packId, lang), built = lib.manifestFor(packId, lang);
  if (review.contentSha256 !== read.sha256 || !built || built.contentSha256 !== read.sha256 || built.language !== lang || built.packId !== packId) throw unavailable();
  const can = (v: typeof entry.variants.en) => {
    const viewable = lib.canView(v, lib.isReviewer(ctx));
    return { ...v, viewable, files: viewable ? v.files : [], title: viewable ? v.title : null };
  };
  const visibleEntry = { ...entry, variants: { en: can(entry.variants.en), fil: can(entry.variants.fil) } };
  const key=JSON.stringify([packId,lang,read.sha256,sha(JSON.stringify(built)),sha(JSON.stringify(review)),sha(JSON.stringify(visibleEntry)),resolve(fonts)]);
  let cache=caches.get(lib);if(!cache){cache=new Map();caches.set(lib,cache);}
  const hit=cache.get(key);
  if(hit){
    if(unchanged(hit.dependencies)){cache.delete(key);cache.set(key,hit);return hit.result;}
    cache.delete(key);
  }
  const dependencies=new Map<string,string|null>();
  const track=(file:string)=>{const value=stamp(file);dependencies.set(file,value);return value;};
  const detail: PackDetail = { entry: visibleEntry,
    language: lang, content: read.content, review };
  const assets = new Map<string, OfflineAsset>(), readers = new Map<string, () => Uint8Array>();
  const resources: Record<string, string> = {};
  const base = `/api/v1/packs/offline/${packId}/assets/`;
  function add(bytes: Uint8Array, type: OfflineAsset['type'], role: OfflineAsset['role'], resource?: string) {
    const digest = sha(bytes);
    const descriptor: OfflineAsset = { sha256: digest, bytes: bytes.length, type, role, path: `${base}${digest}?lang=${lang}` };
    const existing = assets.get(digest);
    if (existing && (existing.bytes !== descriptor.bytes || existing.type !== type)) throw unavailable();
    assets.set(digest, descriptor); readers.set(digest, () => bytes);
    if (resource) resources[resource] = digest;
    return digest;
  }
  // This is the real reviewed content (all plans, guide, slide text, notes and provenance).
  const document = add(Buffer.from(JSON.stringify(detail)), 'application/json', 'document');
  for (const font of FONTS) {
    const file = resolve(fonts, font);
    if (!track(file)) throw unavailable();
    add(readFileSync(file), 'font/woff2', 'font', `/fonts/${font}`);
  }
  if (read.content.learningAreaId === 'mathematics') {
    // Math currently presents the checked full renders. Thumbnails/metadata alone
    // are not an offline deck; every real slide render must be in the inventory.
    if (built.previews !== read.content.slides.length) throw unavailable();
    for (let n = 1; n <= built.previews; n++) {
      const file = resolve(lib.artifactsDirFor(packId), packId, lang, 'previews', `thumb-${String(n).padStart(2, '0')}.png`);
      if (!track(file)) throw unavailable();
      add(readFileSync(file), 'image/png', 'preview', `/api/v1/packs/${packId}/previews/${n}?lang=${lang}`);
    }
  } else {
    const needed = new Set(read.content.slides.flatMap(s => s.image ? [s.image.slug] : []));
    if(needed.size){const deck=lib.builtFile(packId,lang,'slides',review);if(!deck||!track(deck.path))throw unavailable();}
    const drawings = needed.size ? lib.deckDrawings(packId, lang) : null;
    for (const slug of needed) {
      const drawing = drawings?.get(slug);
      if (!drawing) throw unavailable();
      add(drawing.bytes, 'image/png', 'drawing', `/api/v1/packs/${packId}/media/${encodeURIComponent(slug)}?lang=${lang}`);
    }
  }
  // All three in-app views can show slides and notes. Their complete dependency
  // sets are shared/deduplicated; optional exported files are never added here.
  const viewerAssets = [...assets.keys()].sort();
  const revision = sha(JSON.stringify({ document, assets: viewerAssets }));
  const materials = (['plan', 'guide', 'slides'] as const).map(kind => ({ schema: 1 as const,
    id: `pack:${packId}:${lang}:${kind}`, revision, kind, language: lang, title: read.content.title,
    document, assets: viewerAssets }));
  const exports: Array<{ kind: keyof typeof TYPES; asset: string; filename: string }> = [];
  for (const f of built.files) {
    const verified = lib.builtFile(packId, lang, f.kind, review);
    if (!verified || !track(verified.path) || statSync(verified.path).size !== f.bytes) continue;
    // Do not read all PDFs to open the library. The existing integrity verifier
    // checks actual bytes when this optional file is explicitly downloaded.
    const descriptor: OfflineAsset = { sha256: f.sha256, bytes: f.bytes, type: TYPES[f.kind], role: 'export', path: `${base}${f.sha256}?lang=${lang}` };
    assets.set(f.sha256, descriptor); readers.set(f.sha256, () => lib.verifiedBytes(verified.path, f.sha256));
    exports.push({ kind: f.kind, asset: f.sha256, filename: f.name });
  }
  const inventory = OfflinePack.parse({ schema: 1, packId, language: lang, subject: read.content.learningAreaId,
    grade: entry.grade, term: entry.term, week: entry.week, title: read.content.title,
    publication: entry.variants[lang].status, access: entry.variants[lang].status === 'approved' ? 'public' : 'account',
    sourceContent: read.sha256, assets: [...assets.values()], materials, exports, resources });
  if(!unchanged(dependencies))throw unavailable(); // file changed during assembly
  const result:Result = { inventory:freeze(inventory),
    readAsset(digest: string, offset = 0) {
      const asset = assets.get(digest), readBytes = readers.get(digest);
      if (!asset || !readBytes || !Number.isSafeInteger(offset) || offset < 0 || offset >= asset.bytes) throw new HttpError('not_found', 'This saved file is not available.');
      if(!unchanged(dependencies))throw unavailable();
      const bytes = readBytes();
      if (bytes.byteLength !== asset.bytes || sha(bytes) !== digest) throw unavailable();
      return { binary: bytes.subarray(offset), contentType: asset.type };
    },
  };
  const retained=[...assets.values()].filter(a=>a.role!=='export').reduce((n,a)=>n+a.bytes,0);
  if(retained<=CACHE_BYTES){
    cache.set(key,{result,dependencies,bytes:retained});
    while(cache.size>CACHE_ENTRIES||[...cache.values()].reduce((n,c)=>n+c.bytes,0)>CACHE_BYTES)cache.delete(cache.keys().next().value!);
  }
  return result;
}
