/**
 * Teaching packs library (read-only reference content, like curriculum). Serves the coverage index, a pack's
 * content in English or Filipino, and its prebuilt files (PPTX deck, teacher guide PDF, lesson plans PDF, slide
 * previews) per language.
 *
 * Visibility, per language version: only versions a named human approved (`publication: approved` with passing
 * checks) are public. Drafts are visible to reviewers: any signed-in account in a non-production environment; in
 * production, an account whose email is listed in TALA_PACK_REVIEWERS, or every signed-in account when
 * TALA_PACK_DRAFT_PREVIEW=signed-in (the early preview Luis put on the live site on 19 Nov 2026; drafts stay labelled
 * as drafts everywhere). Signed-out visitors never see draft content. Everyone sees honest per-week status.
 *
 * Files are served only when their bytes match the build manifest for the exact reviewed content.
 * Where the library lives and who may open what is in ./library (shared with the decks module).
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { PackDetail, PackFileKind, PackIndexEntry, PackVariant } from '@hiraia/tala-core/contracts';
import { HttpError, type ServerModule } from '../../kernel/types';
import { packLibrary, type PacksOptions } from './library';
import { offlinePack } from './offline';

export type { PacksOptions } from './library';

const CONTENT_TYPE: Record<PackFileKind, string> = {
  slides: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  guide: 'application/pdf',
  plans: 'application/pdf',
  exercises: 'application/pdf',
  solutions: 'application/pdf',
  diagrams: 'application/pdf',
  templates: 'application/pdf',
};

/** Slide pictures: small WebP thumbnails for Science; the Mathematics pilot ships its checked renders as PNG. */
const PREVIEW_TYPES = [
  ['webp', 'image/webp'],
  ['png', 'image/png'],
] as const;

/** Drawing slugs as the art catalog writes them. */
const SLUG = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;

export function createPacksModule(options: PacksOptions = {}): ServerModule {
  const lib = packLibrary(options);
  const { artifactsDirFor, isReviewer, loadIndex, manifestFor, canView, entryFor, verifiedBytes } = lib;
  let offlineTransfers = 0, offlineBytes = 0;

  const projectVariant = (v: PackVariant, reviewer: boolean): PackVariant => {
    const can = canView(v, reviewer);
    return { ...v, viewable: can, files: can ? v.files : [], title: can ? v.title : null };
  };

  const project = (entry: PackIndexEntry, reviewer: boolean): PackIndexEntry => {
    const variants = { en: projectVariant(entry.variants.en, reviewer), fil: projectVariant(entry.variants.fil, reviewer) };
    return { ...entry, variants, viewable: variants.en.viewable || variants.fil.viewable };
  };

  return {
    name: 'packs',
    migrations: [],
    handlers: {
      'packs.offline': (ctx, input) => offlinePack(lib, ctx, input.params.packId, input.query.lang).inventory,
      'packs.offlineAsset': (ctx, input) => {
        if (offlineTransfers >= 4) throw new HttpError('rate_limited', 'Please retry this download in a moment.');
        const pack = offlinePack(lib, ctx, input.params.packId, input.query.lang);
        const asset = pack.inventory.assets.find(a => a.sha256 === input.params.sha256);
        if (!asset) throw new HttpError('not_found', 'This file is not in this pack.');
        if (offlineBytes + asset.bytes > 128 * 1024 * 1024) throw new HttpError('rate_limited', 'Please retry this download in a moment.');
        const answer:{binary:Uint8Array;contentType:string} = pack.readAsset(asset.sha256, input.query.offset);
        if(input.query.encoding==='gzip'){
          if(input.query.offset!==0||asset.type!=='application/json'||asset.bytes<1024||asset.bytes>4*1024*1024)throw new HttpError('invalid_input','This file uses an identity transfer.');
          // readAsset above verified the original bytes against this exact variant.
          // application/gzip is explicit: no Content-Encoding/transparent decoding.
          answer.binary=gzipSync(answer.binary,{level:9});answer.contentType='application/gzip';
        }
        offlineTransfers++; offlineBytes += asset.bytes;
        let released = false;
        return { ...answer, cacheControl: 'private, max-age=0', held: { withinMs: 5 * 60_000,
          release: () => { if (!released) { released = true; offlineTransfers--; offlineBytes -= asset.bytes; } },
        } };
      },
      'packs.index': (ctx, input) => {
        const index = loadIndex(input.query.subject);
        const reviewer = isReviewer(ctx);
        return { ...index, reviewerView: reviewer, packs: index.packs.map((p) => project(p, reviewer)) };
      },
      'packs.detail': (ctx, input): PackDetail => {
        const lang = input.query.lang;
        const entry = entryFor(ctx, input.params.packId, lang);
        const content = lib.content(entry.packId, lang);
        const review = lib.review(entry.packId, lang);
        return { entry: project(entry, isReviewer(ctx)), language: lang, content, review };
      },
      'packs.file': (ctx, input) => {
        const lang = input.query.lang;
        const entry = entryFor(ctx, input.params.packId, lang);
        const kind = input.params.kind as PackFileKind;
        if (!(kind in CONTENT_TYPE)) throw new HttpError('not_found', 'Unknown file.');
        const f = lib.builtFile(entry.packId, lang, kind);
        if (!f) throw new HttpError('not_found', 'This file has not been built yet.');
        return {
          binary: verifiedBytes(f.path, f.sha256),
          contentType: CONTENT_TYPE[kind],
          filename: f.name,
        };
      },
      'packs.preview': (ctx, input) => {
        const lang = input.query.lang;
        const entry = entryFor(ctx, input.params.packId, lang);
        const n = Number(input.params.slide);
        const manifest = manifestFor(entry.packId, lang);
        if (!manifest || !Number.isInteger(n) || n < 1 || n > manifest.previews) throw new HttpError('not_found', 'No preview for this slide.');
        const stem = resolve(artifactsDirFor(entry.packId), entry.packId, lang, 'previews', `thumb-${String(n).padStart(2, '0')}`);
        const found = PREVIEW_TYPES.find(([ext]) => existsSync(`${stem}.${ext}`));
        if (!found) throw new HttpError('not_found', 'No preview for this slide.');
        // No filename: previews display inline.
        return { binary: new Uint8Array(readFileSync(`${stem}.${found[0]}`)), contentType: found[1], cacheControl: 'private, max-age=3600' };
      },
      /** One drawing exactly as the built deck embeds it (the Hiraia-watermarked derivative). Displays inline. */
      'packs.media': (ctx, input) => {
        const lang = input.query.lang;
        const entry = entryFor(ctx, input.params.packId, lang);
        const slug = input.params.slug;
        if (!SLUG.test(slug)) throw new HttpError('not_found', 'This drawing is not in these slides.');
        const drawings = lib.deckDrawings(entry.packId, lang);
        if (!drawings) throw new HttpError('not_found', 'These slides have not been built yet.');
        const drawing = drawings.get(slug);
        if (!drawing) throw new HttpError('not_found', 'This drawing is not in these slides.');
        return { binary: drawing.bytes, contentType: 'image/png', cacheControl: 'private, max-age=86400' };
      },
    },
  };
}

export const packsModule = createPacksModule();
