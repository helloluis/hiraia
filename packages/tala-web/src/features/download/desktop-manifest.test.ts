import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DESKTOP_PREFIX, desktopManifest, releaseApproved, type DesktopManifest } from './desktop-manifest';
import { readApkManifest, readDesktopManifest } from './read-manifests';
import type { ApkManifest } from './apk-manifest';
import { en } from '../../i18n/en';
import { fil } from '../../i18n/fil';

// tsx compiles the components' JSX with the classic runtime (tsconfig keeps "jsx": "preserve" for Next), so React
// must exist before they load: set it, then import them.
(globalThis as { React?: typeof React }).React = React;
const { DesktopDownloads } = await import('./DesktopDownloads');
const { DownloadSection } = await import('../landing/DownloadSection');
const { LangProvider } = await import('../../i18n');

const HERE = fileURLToPath(new URL('.', import.meta.url));
// A byte-for-byte copy of the original manifest of the approved set (production-check run 46142209678).
const ORIGINAL = readFileSync(resolve(HERE, 'fixtures/desktop-release-production-1.json'));
const SOURCE = 'c8d99c04851ea824877975e7f8503974d3382886';

/** What stage-release.py promote publishes as desktop-latest.json for an immutable directory. */
function published(manifest: Record<string, unknown>, base = DESKTOP_PREFIX): Record<string, any> {
  const m = structuredClone(manifest) as Record<string, any>;
  for (const a of m.artifacts) a.url = `${base}/${m.release}/${m.sourceCommit}/${a.file}`;
  m.status = 'released';
  m.manifestUrl = `${base}/${m.release}/${m.sourceCommit}/desktop-release.json`;
  return m;
}
const original = () => JSON.parse(ORIGINAL.toString('utf8')) as Record<string, any>;

test('the fixture is the original approved manifest, untouched', () => {
  assert.equal(createHash('sha256').update(ORIGINAL).digest('hex'), 'c87fbd2cfba9687e58e5e4238882a03aca7d572c5fd8aee9313d40416d0cf035');
  const m = original();
  assert.equal(m.release, 'tala-desktop-preview-production-1');
  assert.equal(m.sourceCommit, SOURCE);
  assert.deepEqual(
    m.artifacts.map((a: any) => [a.file, a.bytes, a.sha256]),
    [
      ['Tala-0.1.0-win-x64.exe', 121509249, 'a0e6922e9f321a397b9dd199d6d674191a9652e7c0754374e29ce41c9c241b7c'],
      ['Tala-0.1.0-mac-arm64.dmg', 120573315, 'fb99be74891a89652d28b210a07e2ed104bab0ade1564aaaa7d2fad9103f9274'],
      ['Tala-0.1.0-mac-x64.dmg', 126586012, '04cdc7a069c3ebb071ccdd71cbc83613cfd0edab520fdd03dda2e4528c5e127d'],
    ]
  );
});

test('the approved set, as promoted, is shown: version, sizes, hashes and links from the manifest only', () => {
  const m = desktopManifest(published(original()));
  assert.ok(m);
  assert.equal(m.version, '0.1.0');
  assert.equal(m.release, 'tala-desktop-preview-production-1');
  assert.equal(m.sourceCommit, SOURCE);
  assert.deepEqual(
    m.artifacts.map((a) => [a.platform, a.arch, a.url, a.bytes, a.sha256.slice(0, 8)]),
    [
      ['win32', 'x64', `${DESKTOP_PREFIX}/tala-desktop-preview-production-1/${SOURCE}/Tala-0.1.0-win-x64.exe`, 121509249, 'a0e6922e'],
      ['darwin', 'arm64', `${DESKTOP_PREFIX}/tala-desktop-preview-production-1/${SOURCE}/Tala-0.1.0-mac-arm64.dmg`, 120573315, 'fb99be74'],
      ['darwin', 'x64', `${DESKTOP_PREFIX}/tala-desktop-preview-production-1/${SOURCE}/Tala-0.1.0-mac-x64.dmg`, 126586012, '04cdc7a0'],
    ]
  );
  // Order is fixed whatever the order in the file.
  const shuffled = published(original());
  shuffled.artifacts.reverse();
  assert.deepEqual(desktopManifest(shuffled)?.artifacts.map((a) => a.file), m.artifacts.map((a) => a.file));
});

test('only the approved preview with its tested source, or a release-path tag, may be shown', () => {
  assert.equal(releaseApproved('tala-desktop-preview-production-1', SOURCE), true);
  assert.equal(releaseApproved('tala-desktop-preview-production-1', 'b'.repeat(40)), false, 'approved tag, another source');
  assert.equal(releaseApproved('tala-desktop-preview-3g', SOURCE), false, 'an arbitrary preview, even of the same commit');
  assert.equal(releaseApproved('tala-desktop-preview-production-2', SOURCE), false);
  assert.equal(releaseApproved('constructor', SOURCE), false);
  assert.equal(releaseApproved('tala-v1-demo.21', 'a'.repeat(40)), true, 'future sets come from the release path');
  assert.equal(releaseApproved('tala-v1-demo.21x', 'a'.repeat(40)), false);
});

/** A complete, consistent set under another identity (as the workflow would build it). */
function retagged(release: string, sourceCommit: string): Record<string, any> {
  const m = original();
  m.release = release;
  m.sourceCommit = sourceCommit;
  for (const a of m.artifacts) Object.assign(a, { release, sourceCommit });
  return published(m);
}

test('everything doubtful hides the whole desktop set', () => {
  const cases: Array<[string, (m: Record<string, any>) => Record<string, any> | unknown]> = [
    ['an arbitrary preview release', () => retagged('tala-desktop-preview-3g', SOURCE)],
    ['the approved tag with another source', () => retagged('tala-desktop-preview-production-1', 'b'.repeat(40))],
    ['a missing platform', (m) => ((m.artifacts = m.artifacts.slice(0, 2)), m)],
    ['a duplicated platform', (m) => ((m.artifacts[2] = { ...m.artifacts[1] }), m)],
    ['a mixed version', (m) => ((m.artifacts[1].version = '0.1.1'), m)],
    ['a mixed source', (m) => ((m.artifacts[0].sourceCommit = 'c'.repeat(40)), m)],
    ['a dirty build', (m) => ((m.artifacts[0].sourceDirty = true), m)],
    ['a link on another host', (m) => ((m.artifacts[0].url = m.artifacts[0].url.replace('tala.hiraia.org', 'example.com')), m)],
    ['a plain-HTTP link', (m) => ((m.artifacts[2].url = m.artifacts[2].url.replace('https:', 'http:')), m)],
    ['a link outside the immutable directory', (m) => ((m.artifacts[1].url = `${DESKTOP_PREFIX}/Tala-0.1.0-mac-arm64.dmg`), m)],
    ['a renamed file', (m) => ((m.artifacts[0].file = 'Tala-setup.exe'), m)],
    ['a bad checksum', (m) => ((m.artifacts[0].sha256 = 'XYZ'), m)],
    ['a zero size', (m) => ((m.artifacts[0].bytes = 0), m)],
    ['not promoted (original status)', () => original()],
    ['another hosted origin', (m) => ((m.hostedOrigin = 'https://example.com'), m)],
    ['a non-object', () => 'released'],
    ['an array', () => []],
    ['null', () => null],
  ];
  for (const [name, edit] of cases) assert.equal(desktopManifest(edit(published(original()))), null, name);
  assert.equal(desktopManifest(published(original()), 'http://tala.hiraia.org/download/desktop'), null, 'a non-HTTPS prefix');
});

test('the readers: missing or invalid files hide the desktop set; Android is read independently', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'tala-download-'));
  const previous = process.env.TALA_DOWNLOAD_DIR;
  process.env.TALA_DOWNLOAD_DIR = dir;
  try {
    writeFileSync(join(dir, 'tala-apk.json'), JSON.stringify({ file: '/download/tala.apk', version: '1.0.0-demo.1', versionCode: 1, buildDate: '2026-11-14T03:46:53Z', sha256: 'e'.repeat(64), bytes: 22785838, minAndroid: '7.0 (API 24)', applicationId: 'com.hiraia.tala.next' }));
    assert.equal(await readDesktopManifest(), null, 'no desktop folder');
    mkdirSync(join(dir, 'desktop'));
    writeFileSync(join(dir, 'desktop', 'desktop-latest.json'), '{not json');
    assert.equal(await readDesktopManifest(), null, 'unreadable pointer');
    writeFileSync(join(dir, 'desktop', 'desktop-latest.json'), JSON.stringify(retagged('tala-desktop-preview-3g', SOURCE)));
    assert.equal(await readDesktopManifest(), null, 'unapproved pointer');
    assert.equal((await readApkManifest('tala-apk.json'))?.applicationId, 'com.hiraia.tala.next', 'Android unaffected');
    writeFileSync(join(dir, 'desktop', 'desktop-latest.json'), JSON.stringify(published(original())));
    assert.equal((await readDesktopManifest())?.artifacts.length, 3);
  } finally {
    if (previous === undefined) delete process.env.TALA_DOWNLOAD_DIR;
    else process.env.TALA_DOWNLOAD_DIR = previous;
    rmSync(dir, { recursive: true, force: true });
  }
});

const ANDROID: ApkManifest = { file: '/download/tala.apk', version: '1.0.0-demo.1', versionCode: 1, buildDate: '2026-11-14T03:46:53Z', sha256: 'e'.repeat(64), bytes: 22785838, minAndroid: '7.0 (API 24)', applicationId: 'com.hiraia.tala.next' };
const render = (lang: 'en' | 'fil', element: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement(LangProvider, { initial: lang, children: element }));
const strip = (html: string) => html.replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"');

test('homepage: without a valid desktop set only Android shows; with neither, the section is absent', () => {
  for (const lang of ['en', 'fil'] as const) {
    const html = render(lang, createElement(DownloadSection, { android: ANDROID, desktop: null }));
    assert.match(html, /id="download"/);
    assert.match(html, /href="\/download\/tala\.apk"/);
    assert.doesNotMatch(html, /download-tab-windows|download-tab-mac|Tala-0\.1\.0/);
    assert.equal(render(lang, createElement(DownloadSection, { android: null, desktop: null })), '');
  }
});

test('homepage: all three desktop builds, preview labels, and the cautions and open checks before every button', () => {
  const desktop = desktopManifest(published(original())) as DesktopManifest;
  for (const lang of ['en', 'fil'] as const) {
    const s = lang === 'en' ? en : fil;
    const html = strip(render(lang, createElement(DownloadSection, { android: ANDROID, desktop })));
    for (const a of desktop.artifacts) assert.ok(html.includes(`href="${a.url}"`), `${lang}: ${a.file} linked`);
    assert.ok(html.includes(s['download.badgePreview']));
    assert.ok(html.includes(s['download.chooseDevice']));
    for (const edition of ['windows', 'mac'] as const) {
      const start = html.indexOf(`id="download-panel-${edition}"`);
      const panel = html.slice(start, html.indexOf('</article>', start));
      const firstLink = panel.indexOf('download=""');
      for (const key of ['download.desktop.unsigned', 'download.desktop.limits', edition === 'windows' ? 'download.desktop.windowsHelp' : 'download.desktop.macHelp'] as const)
        assert.ok(panel.indexOf(s[key]) >= 0 && panel.indexOf(s[key]) < firstLink, `${lang} ${edition}: ${key} comes before the download button`);
      assert.ok(panel.includes(s['download.desktop.updates']), `${lang} ${edition}: manual updates said`);
    }
    assert.match(html, /v0\.1\.0 · 115\.9 MB · EXE/);
    assert.match(html, /v0\.1\.0 · 115\.0 MB · DMG/);
    assert.match(html, /v0\.1\.0 · 120\.7 MB · DMG/);
  }
});

test('/download: the desktop section appears only with a valid set, with each checksum and the source commit', () => {
  assert.equal(render('en', createElement(DesktopDownloads, { manifest: null })), '');
  const desktop = desktopManifest(published(original())) as DesktopManifest;
  for (const lang of ['en', 'fil'] as const) {
    const s = lang === 'en' ? en : fil;
    const html = strip(render(lang, createElement(DesktopDownloads, { manifest: desktop })));
    assert.match(html, /id="desktop"/);
    for (const a of desktop.artifacts) {
      assert.ok(html.includes(`href="${a.url}"`));
      assert.ok(html.includes(a.sha256));
    }
    assert.ok(html.includes(SOURCE));
    assert.ok(html.indexOf(s['download.desktop.unsigned']) < html.indexOf('download=""'), `${lang}: caution before the links`);
    assert.ok(html.indexOf(s['download.desktop.limits']) < html.indexOf('download=""'), `${lang}: open checks before the links`);
  }
});
