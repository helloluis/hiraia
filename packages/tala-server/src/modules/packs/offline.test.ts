import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync, statSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { PackDetail, PackIndex, PackLang } from '@hiraia/tala-core/contracts';
import { OfflinePack, availableEditions, selectEditions, planOfflineBatch } from '../../../../tala-core/src/contracts/offline';
import { offlinePack } from './offline';
import type { PackLibrary } from './library';
import type { Ctx } from '../../kernel/types';

const digest = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex');
const root = new URL('./test-fixtures/offline-synthetic/', import.meta.url);
const syntheticContent = JSON.parse(readFileSync(new URL('pack.json', root), 'utf8'));
const syntheticReview = JSON.parse(readFileSync(new URL('review.json', root), 'utf8'));
const teacher = { user: { id: 'synthetic-unit-account' } } as Ctx;

function fixture(t: { after: (fn: () => void) => void }, math = false) {
  const dir = mkdtempSync(join(tmpdir(), 'tala-offline-manifest-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const content = structuredClone(syntheticContent);
  content.packId='sci26-g4-t1-w08';content.grade='4';content.term=1;content.week=8;
  if (math) { content.packId = 'math26-g4-t1-w08'; content.learningAreaId = 'mathematics'; }
  const id = content.packId, bytes = Buffer.from(JSON.stringify(content)), sha256 = digest(bytes);
  const review = { ...structuredClone(syntheticReview), packId: id, contentSha256: sha256 };
  const file = Buffer.from('%PDF synthetic parser fixture, not a reader sample');
  const built = { packId: id, language: 'en' as PackLang, contentSha256: sha256, previews: content.slides.length,
    files: [{ kind: 'guide' as const, name: 'guide.pdf', sha256: digest(file), bytes: file.length }] };
  const variant = (language: PackLang, viewable = true) => ({ language, status: viewable ? 'draft' as const : 'not_built' as const,
    title: viewable ? content.title : null, viewable, files: viewable ? built.files : [], slideCount: viewable ? content.slides.length : null,
    illustratedSlides: null, review: null });
  const entry = { packId: id, grade: '4', term: 1, week: 8, topic: content.title, competencyIds: [], status: 'draft' as const,
    viewable: true, variants: { en: variant('en'), fil: variant('fil', false) } };
  const index: PackIndex = { subject: math ? 'mathematics' : 'science', curriculumVersion: 'fixture', libraryVersion: 'fixture', reviewerView: true,
    counts: { targets: 300, approved: 0, draft: 1, needsWork: 0, failed: 0, notBuilt: 299 }, packs: [entry] };
  const images = new Map(content.slides.filter((s: { image?: { slug: string } }) => s.image)
    .map((s: { image: { slug: string } }) => [s.image.slug, { bytes: Buffer.from(`synthetic image ${s.image.slug}`) }]));
  writeFileSync(join(dir, 'guide.pdf'), file);
  if (math) {
    mkdirSync(join(dir, id, 'en', 'previews'), { recursive: true });
    for (let n = 1; n <= content.slides.length; n++) writeFileSync(join(dir, id, 'en', 'previews', `thumb-${String(n).padStart(2, '0')}.png`), Buffer.from(`synthetic render ${n}`));
  }
  const fonts=join(dir,'fonts');mkdirSync(fonts);
  for(const name of ['fraunces-semibold.woff2','tala-slide-sans-regular.woff2','tala-slide-sans-bold.woff2','tala-slide-serif-bold.woff2'])writeFileSync(join(fonts,name),Buffer.from('synthetic '+name));
  let checks = 0, verifications = 0, drawings = 0;
  const lib = {
    entryFor(ctx: Ctx) { checks++; if (!ctx.user) throw new Error('draft access refused'); return entry; },
    readContent: () => ({ content, sha256 }), review: () => review, manifestFor: () => built,
    isReviewer: (ctx: Ctx) => Boolean(ctx.user), canView: (v: { viewable: boolean }) => v.viewable,
    artifactsDirFor: () => dir, deckDrawings: () => {drawings++;return images;},
    builtFile: () => ({ name: 'guide.pdf', path: join(dir, 'guide.pdf'), sha256: digest(file) }),
    verifiedBytes: () => { verifications++; return file; },
  } as unknown as PackLibrary;
  return { lib, id, index, entry, content, built, review, images, dir, fonts, checks: () => checks, verifications: () => verifications, drawings:()=>drawings };
}

test('complete science viewer dependencies exclude optional PDFs and keep source content/provenance', t => {
  const f = fixture(t), result = offlinePack(f.lib, teacher, f.id, 'en');
  assert.equal(f.checks(), 1);
  assert.equal(f.verifications(), 0, 'opening manifest does not load PDF collection');
  const m = result.inventory;
  assert.equal(m.access, 'account'); assert.equal(m.publication, 'draft');
  assert.equal(m.materials.length, 3);
  assert.equal(m.assets.filter(a => a.role === 'font').length, 4);
  assert.equal(m.assets.filter(a => a.role === 'drawing').length, f.images.size);
  const doc = JSON.parse(Buffer.from(result.readAsset(m.materials[0]!.document).binary).toString()) as PackDetail;
  assert.deepEqual(doc.content, f.content);
  assert.equal(doc.review.contentSha256, m.sourceContent);
  for (const material of m.materials) {
    assert.ok(material.assets.length > 5);
    assert.ok(!material.assets.includes(m.exports[0]!.asset));
  }
  result.readAsset(m.exports[0]!.asset); assert.equal(f.verifications(), 1);
  const asset = m.assets.find(a => a.role === 'document')!;
  assert.equal(result.readAsset(asset.sha256, 17).binary.length, asset.bytes - 17);
  assert.throws(() => result.readAsset(asset.sha256, asset.bytes));
  assert.throws(() => result.readAsset('../other-account'));
});

test('draft denial precedes reads; content revision mismatch and absent images fail closed', t => {
  const f = fixture(t);
  assert.throws(() => offlinePack(f.lib, { user: null } as Ctx, f.id, 'en'), /draft access refused/);
  f.built.contentSha256 = '0'.repeat(64);
  assert.throws(() => offlinePack(f.lib, teacher, f.id, 'en'), /being rebuilt/);
  f.built.contentSha256 = digest(JSON.stringify(f.content));
  f.images.clear();
  assert.throws(() => offlinePack(f.lib, teacher, f.id, 'en'), /being rebuilt/);
});

test('math deck requires every checked render, not a thumbnail count or JSON alone', t => {
  const f = fixture(t, true), result = offlinePack(f.lib, teacher, f.id, 'en');
  assert.equal(result.inventory.assets.filter(a => a.role === 'preview').length, f.content.slides.length);
  rmSync(join(f.dir, f.id, 'en', 'previews', 'thumb-02.png'));
  assert.throws(() => offlinePack(f.lib, teacher, f.id, 'en'), /being rebuilt/);
});

test('asset requests reuse the verified inventory while every request rechecks visibility',t=>{
  const f=fixture(t),first=offlinePack(f.lib,teacher,f.id,'en',f.fonts);
  for(const a of first.inventory.assets){
    const hit=offlinePack(f.lib,teacher,f.id,'en',f.fonts);assert.equal(hit,first);
    assert.equal(digest(hit.readAsset(a.sha256).binary),a.sha256);
  }
  assert.equal(f.drawings(),1,'no repeated deck dependency assembly');
  assert.equal(f.verifications(),1,'only requested export reads PDF bytes');
  assert.equal(f.checks(),first.inventory.assets.length+1);
  assert.throws(()=>offlinePack(f.lib,{user:null} as Ctx,f.id,'en',f.fonts),/draft access refused/);
  assert.throws(()=>{first.inventory.materials.push(first.inventory.materials[0]!);},TypeError);
});

test('cache invalidates metadata, review, manifest and same-size file changes; stale reads fail closed',t=>{
  const f=fixture(t),read=()=>offlinePack(f.lib,teacher,f.id,'en',f.fonts);
  let prior=read();
  f.entry.topic+=' updated';let next=read();assert.notEqual(next,prior);prior=next;
  f.review.contentSha256='0'.repeat(64);assert.throws(read,/being rebuilt/);
  f.review.contentSha256=f.built.contentSha256;
  f.built.files[0]!.name='new-guide.pdf';next=read();assert.notEqual(next,prior);prior=next;
  const file=join(f.fonts,'fraunces-semibold.woff2'),st=statSync(file),bytes=readFileSync(file);bytes[0]=bytes[0]!^1;
  writeFileSync(file,bytes);utimesSync(file,st.atime,st.mtime); // ctime still invalidates
  assert.throws(()=>prior.readAsset(prior.inventory.materials[0]!.document),/being rebuilt/);
  next=read();assert.notEqual(next,prior);assert.ok(next.inventory.assets.some(a=>a.sha256===digest(bytes)));
  assert.notEqual(next.inventory.materials[0]!.revision,prior.inventory.materials[0]!.revision);
  rmSync(file);assert.throws(read,/being rebuilt/);
});

test('cache does not reuse a more privileged language projection or another library instance',t=>{
  const f=fixture(t),first=offlinePack(f.lib,teacher,f.id,'en',f.fonts);
  f.lib.canView=()=>false;
  const narrowed=offlinePack(f.lib,teacher,f.id,'en',f.fonts);assert.notEqual(narrowed,first);
  const doc=JSON.parse(Buffer.from(narrowed.readAsset(narrowed.inventory.materials[0]!.document).binary).toString());
  assert.equal(doc.entry.variants.en.viewable,false);assert.deepEqual(doc.entry.variants.en.files,[]);
  const other=fixture(t);assert.notEqual(offlinePack(other.lib,teacher,other.id,'en',other.fonts),first);
});

test('inventory counts language editions actually available; grade and term intersect', t => {
  const f = fixture(t), second = structuredClone(f.entry);
  second.packId = 'sci26-g5-t2-w10'; second.grade = '5'; second.term = 2;
  second.variants.fil = { ...second.variants.en, language: 'fil' };
  f.index.packs.push(second);
  assert.equal(availableEditions([f.index, f.index]).length, 3, 'target count 300 and duplicate indices do not inflate inventory');
  assert.equal(selectEditions([f.index], { grade: '5', term: 1 }).length, 0);
  assert.equal(selectEditions([f.index], { grade: '5', term: 2 }).length, 2);
  assert.equal(selectEditions([f.index], { grade: '5', term: 2, language: 'fil' }).length, 1);
  assert.equal(selectEditions([f.index], { subject: 'mathematics' }).length, 0);
});

test('batch estimate deduplicates real bytes and skips only verified hashes', t => {
  const f = fixture(t), pack = offlinePack(f.lib, teacher, f.id, 'en').inventory;
  const all = planOfflineBatch([pack, pack], new Set());
  assert.equal(all.materials.length, 3);
  assert.equal(all.assets.length, pack.assets.length - pack.exports.length);
  assert.equal(all.remainingBytes, all.logicalBytes);
  const first = all.assets[0]!;
  const cached = planOfflineBatch([pack], new Set([first.sha256]));
  assert.equal(cached.remainingBytes, all.logicalBytes - first.bytes);
  const invalid = structuredClone(pack); invalid.assets[0]!.path = 'https://other.invalid/file';
  assert.equal(OfflinePack.safeParse(invalid).success, false);
  invalid.assets[0]!.path = pack.assets[0]!.path; invalid.materials[0]!.assets.push(pack.exports[0]!.asset);
  assert.equal(OfflinePack.safeParse(invalid).success, false);
});
