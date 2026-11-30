/**
 * Deliberately saved teaching materials. Availability is a statement about verified
 * files on one device; it is independent of account ownership and cloud sync.
 * URLs are same-origin read-only endpoints, never arbitrary filesystem paths.
 */
import { z } from 'zod';
import { PACK_ID_PATTERN, PackLang, PackSubject, PackFileKind, type PackIndex } from './packs';

export const OfflineHash = z.string().regex(/^[a-f0-9]{64}$/);
export const OfflineKind = z.enum(['plan', 'guide', 'slides', 'file']);
export type OfflineKind = z.infer<typeof OfflineKind>;
export const OfflineState = z.enum(['online-only', 'downloading', 'saved', 'failed', 'partial', 'update-available']);
export type OfflineState = z.infer<typeof OfflineState>;
export const OFFLINE_MAX_ASSET_BYTES = 128 * 1024 * 1024;
export const OFFLINE_MAX_PACK_BYTES = 256 * 1024 * 1024;

export const OfflineAsset = z.object({
  sha256: OfflineHash,
  bytes: z.number().int().min(1).max(OFFLINE_MAX_ASSET_BYTES),
  type: z.enum(['application/json', 'application/pdf', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'image/png', 'image/webp', 'font/woff2']),
  role: z.enum(['document', 'drawing', 'preview', 'font', 'export']),
  /** A validated API path; absolute URLs, redirects and caller-supplied paths are forbidden. */
  path: z.string().max(400).regex(/^\/api\/v1\/packs\/offline\/(sci26|math26)-g(3|4|5|6|7|8|9|10)-t[1-3]-w\d{2}\/assets\/[a-f0-9]{64}\?lang=(en|fil)$/),
}).strict();
export type OfflineAsset = z.infer<typeof OfflineAsset>;

export const OfflineMaterial = z.object({
  schema: z.literal(1),
  id: z.string().min(1).max(240),
  revision: OfflineHash,
  kind: OfflineKind,
  language: PackLang,
  title: z.string().min(1).max(500),
  document: OfflineHash,
  assets: z.array(OfflineHash).min(1).max(512),
}).strict().superRefine((m, ctx) => {
  if (!m.assets.includes(m.document) || new Set(m.assets).size !== m.assets.length) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Material needs its document and unique dependencies.' });
  }
});
export type OfflineMaterial = z.infer<typeof OfflineMaterial>;

export const OfflinePack = z.object({
  schema: z.literal(1),
  packId: z.string().regex(PACK_ID_PATTERN), language: PackLang, subject: PackSubject,
  grade: z.string().regex(/^(3|4|5|6|7|8|9|10)$/), term: z.number().int().min(1).max(3), week: z.number().int().min(1).max(20),
  title: z.string().min(1).max(500),
  publication: z.enum(['approved', 'draft', 'needs_work']),
  /** Drafts and personal material are tied to the authenticated account, including on shared devices. */
  access: z.enum(['public', 'account']),
  sourceContent: OfflineHash,
  assets: z.array(OfflineAsset).min(1).max(512),
  materials: z.array(OfflineMaterial).length(3),
  exports: z.array(z.object({ kind: PackFileKind, asset: OfflineHash, filename: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,180}\.(pdf|pptx)$/) }).strict()).max(7),
  /** Original logical resource path -> immutable asset hash, for resolving images and fonts offline. */
  resources: z.record(z.string().max(400), OfflineHash),
}).strict().superRefine((p, ctx) => {
  const fail = (message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, message });
  const assets = new Map(p.assets.map(a => [a.sha256, a]));
  if (assets.size !== p.assets.length || p.assets.reduce((n, a) => n + a.bytes, 0) > OFFLINE_MAX_PACK_BYTES) fail('Invalid asset inventory.');
  if (new Set(p.materials.map(m => m.kind)).size !== 3 || p.materials.some(m => m.kind === 'file')) fail('All three reading materials are required.');
  if (new Set(p.materials.map(m => m.id)).size !== 3) fail('Material IDs must be unique.');
  for (const a of p.assets) {
    if (a.path !== `/api/v1/packs/offline/${p.packId}/assets/${a.sha256}?lang=${p.language}`) fail('Asset source differs from this language edition.');
  }
  for (const m of p.materials) {
    if (m.language !== p.language || m.assets.some(h => !assets.has(h)) || assets.get(m.document)?.role !== 'document') fail('Incomplete material dependencies.');
    if (m.assets.some(h => assets.get(h)?.role === 'export')) fail('Optional PDF/PPTX exports must stay on demand.');
  }
  if (p.exports.some(f => assets.get(f.asset)?.role !== 'export')) fail('Export is absent from inventory.');
  if (Object.values(p.resources).some(h => !assets.has(h))) fail('Missing resource.');
  if (p.publication !== 'approved' && p.access !== 'account') fail('Draft content needs an account.');
});
export type OfflinePack = z.infer<typeof OfflinePack>;

/** Denominator = viewable language editions actually published, never target weeks. */
export function availableEditions(indexes: readonly PackIndex[]) {
  const seen = new Set<string>();
  return indexes.flatMap(index => index.packs.flatMap(p => (['en', 'fil'] as const).flatMap(language => {
    const variant = p.variants[language], id = `${p.packId}:${language}`;
    if (!variant.viewable || !['approved', 'draft', 'needs_work'].includes(variant.status) || seen.has(id)) return [];
    seen.add(id);
    return [{ id, packId: p.packId, language, subject: index.subject, grade: p.grade, term: p.term, week: p.week,
      title: variant.title ?? p.topic, status: variant.status, files: variant.files }];
  })));
}
export interface OfflineSelection { grade?: string; term?: number; subject?: z.infer<typeof PackSubject>; language?: z.infer<typeof PackLang> }
export function selectEditions(indexes: readonly PackIndex[], selection: OfflineSelection) {
  return availableEditions(indexes).filter(p =>
    (!selection.grade || p.grade === selection.grade) && (!selection.term || p.term === selection.term) &&
    (!selection.subject || p.subject === selection.subject) && (!selection.language || p.language === selection.language));
}

/** Deduplicate only actual payloads. A catalogue/manifest is never a saved material. */
export function planOfflineBatch(packs: readonly OfflinePack[], savedHashes: ReadonlySet<string>, kinds: readonly OfflineKind[] = ['plan', 'guide', 'slides']) {
  const assets = new Map<string, OfflineAsset>(), materials = new Map<string, OfflineMaterial>();
  for (const p of packs) for (const m of p.materials) if (kinds.includes(m.kind)) {
    materials.set(m.id, m);
    for (const h of m.assets) {
      const a = p.assets.find(x => x.sha256 === h)!;
      const previous = assets.get(h);
      if (!a || previous && (previous.bytes !== a.bytes || previous.type !== a.type)) throw new Error('Conflicting offline asset.');
      assets.set(h, a);
    }
  }
  const missing = [...assets.values()].filter(a => !savedHashes.has(a.sha256));
  return { materials: [...materials.values()], assets: [...assets.values()], missing,
    logicalBytes: [...assets.values()].reduce((n, a) => n + a.bytes, 0),
    remainingBytes: missing.reduce((n, a) => n + a.bytes, 0) };
}
