/** Read-only, complete inventories for explicitly saved packs. Existing visibility and
 * verifiedBytes are authoritative; this adds no alternate way to see a draft. */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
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

export function offlinePack(lib: PackLibrary, ctx: Ctx, packId: string, lang: PackLang, fonts = FONT_DIR) {
  const entry = lib.entryFor(ctx, packId, lang); // must precede ANY file inspection
  const read = lib.readContent(packId, lang), review = lib.review(packId, lang), built = lib.manifestFor(packId, lang);
  if (review.contentSha256 !== read.sha256 || !built || built.contentSha256 !== read.sha256 || built.language !== lang || built.packId !== packId) throw unavailable();
  const can = (v: typeof entry.variants.en) => {
    const viewable = lib.canView(v, lib.isReviewer(ctx));
    return { ...v, viewable, files: viewable ? v.files : [], title: viewable ? v.title : null };
  };
  const detail: PackDetail = { entry: { ...entry, variants: { en: can(entry.variants.en), fil: can(entry.variants.fil) } },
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
    if (!existsSync(file)) throw unavailable();
    add(readFileSync(file), 'font/woff2', 'font', `/fonts/${font}`);
  }
  if (read.content.learningAreaId === 'mathematics') {
    // Math currently presents the checked full renders. Thumbnails/metadata alone
    // are not an offline deck; every real slide render must be in the inventory.
    if (built.previews !== read.content.slides.length) throw unavailable();
    for (let n = 1; n <= built.previews; n++) {
      const file = resolve(lib.artifactsDirFor(packId), packId, lang, 'previews', `thumb-${String(n).padStart(2, '0')}.png`);
      if (!existsSync(file)) throw unavailable();
      add(readFileSync(file), 'image/png', 'preview', `/api/v1/packs/${packId}/previews/${n}?lang=${lang}`);
    }
  } else {
    const needed = new Set(read.content.slides.flatMap(s => s.image ? [s.image.slug] : []));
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
    if (!verified || !existsSync(verified.path) || statSync(verified.path).size !== f.bytes) continue;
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
  return { inventory,
    readAsset(digest: string, offset = 0) {
      const asset = assets.get(digest), readBytes = readers.get(digest);
      if (!asset || !readBytes || !Number.isSafeInteger(offset) || offset < 0 || offset >= asset.bytes) throw new HttpError('not_found', 'This saved file is not available.');
      const bytes = readBytes();
      if (bytes.byteLength !== asset.bytes || sha(bytes) !== digest) throw unavailable();
      return { binary: bytes.subarray(offset), contentType: asset.type };
    },
  };
}
