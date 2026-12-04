import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  CLOSING_QUOTE,
  EARLY_CONCEPT_ASSETS,
  GRANT_AND_QVAC,
  HEADLINE_STATS,
  MAJOR_HIGHLIGHTS,
  ORIGINAL_MAY_PITCH_SLIDES,
  PILOT_SITES,
  PLATFORMS_SHOWCASE,
  PRERELEASE_SCREENSHOTS,
  SCHOOL_REPORT_CARDS,
  SEP_PITCH_SLIDES,
  VOICE_MODELS_SECTION,
  YEAR_ONE_HERO,
} from './year-one';

const PUBLIC_DIR = path.resolve(import.meta.dirname, '../../public');

const EXPECTED_REPORT_SHA256: Record<string, string> = {
  '/year-one/reports/cornelio-lintawagin-grade-4-science-report-redacted.pdf':
    '902e95e05df58a4c37fe436924092bea2064c59df1f83a93ed8fe3041385166a',
  '/year-one/reports/calapacuan-grade-6-science-report-redacted.pdf':
    'a4718b492f1b26c7ea56416d7d5a044e6195d546e2b650acb4942c85d5129473',
  '/year-one/reports/daanghari-grades-3-6-science-remediation-report-redacted.pdf':
    '82107553188eaf2e430228f49b4813fcf34fa19f713edf7546808b860cb3482e',
};

test('four headline stats match Luis specs and reproducible learner-weighted relative improvement (+85%)', () => {
  assert.equal(HEADLINE_STATS.length, 4);
  assert.deepEqual(HEADLINE_STATS[0], { value: '$18k', label: 'Tether Research Grant' });
  assert.deepEqual(HEADLINE_STATS[1], { value: '150', label: 'Mobile phones donated by YGG' });
  assert.deepEqual(HEADLINE_STATS[2], { value: '5', label: 'Philippine pilot schools' });

  const cohorts = SCHOOL_REPORT_CARDS.flatMap((c) => c.cohorts);
  const totalN = cohorts.reduce((acc, c) => acc + c.learners, 0);
  assert.equal(totalN, 138, 'Expected N = 138 learners (29 + 28 + 32 + 49)');
  const preBar = cohorts.reduce((acc, c) => acc + c.learners * c.prePct, 0) / totalN;
  const postBar = cohorts.reduce((acc, c) => acc + c.learners * c.postPct, 0) / totalN;
  const relativeIncreasePct = ((postBar - preBar) / preBar) * 100;
  assert.equal(Math.round(relativeIncreasePct), 85, `Expected +85% relative gain, got ${relativeIncreasePct}`);
  assert.deepEqual(HEADLINE_STATS[3], {
    value: '+85%',
    label: 'Average improvement in student exam scores',
  });
});

test('all five pilot sites are present (3 reported, 2 pending) and 3 durable redacted report PDFs match verified SHA-256 hashes', () => {
  assert.equal(PILOT_SITES.length, 5);
  assert.equal(PILOT_SITES.filter((s) => s.reportStatus === 'reported').length, 3);
  assert.equal(PILOT_SITES.filter((s) => s.reportStatus === 'pending').length, 2);

  assert.equal(SCHOOL_REPORT_CARDS.length, 3);
  for (const card of SCHOOL_REPORT_CARDS) {
    assert.ok(card.reportUrl.startsWith('/year-one/reports/'), `Expected durable site-relative report URL: ${card.reportUrl}`);
    assert.ok(!card.reportUrl.includes('lnj.b11.dev'), `Expiring relay URL must not ship: ${card.reportUrl}`);
    const full = path.join(PUBLIC_DIR, card.reportUrl);
    assert.ok(fs.existsSync(full), `Missing durable report PDF: ${full}`);
    const actualSha = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
    assert.equal(actualSha, EXPECTED_REPORT_SHA256[card.reportUrl], `SHA-256 mismatch for ${card.reportUrl}`);
    assert.ok(card.timingCopy.toLowerCase().includes('before hiraia was introduced'));
  }
});

test('closing quote matches supplied text and attribution verbatim', () => {
  assert.equal(CLOSING_QUOTE.author, 'ANN REA S. GLORIOSO');
  assert.equal(CLOSING_QUOTE.role, 'Navotas science coordinator');
  assert.match(
    CLOSING_QUOTE.quote,
    /The comparison of pre-test and post-test results revealed notable improvements in learners’ mean scores following the utilization of the HIRAIA application as a supplementary remediation tool\./,
  );
  assert.match(
    CLOSING_QUOTE.quote,
    /enhancing learners’ understanding of the subject competencies\./,
  );
});

test('every referenced local public image and voice audio asset exists on disk', () => {
  const localAssets: string[] = [
    ...ORIGINAL_MAY_PITCH_SLIDES.map((s) => s.src),
    ...SEP_PITCH_SLIDES.map((s) => s.src),
    ...EARLY_CONCEPT_ASSETS.map((a) => a.src),
    ...PRERELEASE_SCREENSHOTS.map((a) => a.src),
    ...VOICE_MODELS_SECTION.samples.map((s) => s.src),
    ...PLATFORMS_SHOWCASE.map((p) => p.image.src),
    ...PILOT_SITES.flatMap((p) => (p.photo ? [p.photo.src] : [])),
    ...SCHOOL_REPORT_CARDS.map((c) => c.excerpt.src),
  ];

  for (const rel of localAssets) {
    assert.ok(rel.startsWith('/'), `Asset must be site-relative: ${rel}`);
    assert.ok(!rel.includes('originals'), `Must never reference private originals: ${rel}`);
    const full = path.join(PUBLIC_DIR, rel);
    assert.ok(fs.existsSync(full), `Missing public asset: ${full}`);
    assert.ok(fs.statSync(full).size > 1000, `Asset suspiciously small: ${full}`);
  }
});

test('no expiring relay links, pupil pseudonyms, Drive IDs, withheld child photos, uncropped Siay banner, or /pilots links appear in public data', () => {
  const serialized = JSON.stringify({
    HEADLINE_STATS,
    MAJOR_HIGHLIGHTS,
    ORIGINAL_MAY_PITCH_SLIDES,
    SEP_PITCH_SLIDES,
    EARLY_CONCEPT_ASSETS,
    PRERELEASE_SCREENSHOTS,
    VOICE_MODELS_SECTION,
    PLATFORMS_SHOWCASE,
    PILOT_SITES,
    SCHOOL_REPORT_CARDS,
    CLOSING_QUOTE,
  });
  assert.ok(!serialized.includes('lnj.b11.dev'), 'Must not ship expiring report-relay URLs');
  assert.ok(!/\b[MF]0[1-9]\b/.test(serialized), 'Must not contain M01/F01 learner codes');
  assert.ok(!serialized.includes('1Crbgc3wlhQTGVvA6TkxGPj9ISCmrUep7'), 'Must not expose Drive file ID');
  assert.ok(!serialized.includes('"/pilots'), 'Must not link to unlinked /pilots route');
  assert.ok(!serialized.includes('siay-nhs-phones.jpg'), 'Must use banner-cropped pilot-siay.webp');
  assert.ok(!serialized.includes('cornelio-lintawagin-launch.jpg'), 'Withheld pupil-face photo must stay omitted');
  assert.ok(!serialized.includes('voice-listener'), 'Unverified child photo must stay omitted');
  assert.ok(!/multi-turn|ripple-tank|interactive simulation/i.test(serialized), 'Obsolete feature talk must be removed');
});

test('grant attribution uses Tether (not Tether Foundation) across authored web source while preserving QVAC Foundation', () => {
  const prohibited = /tether[\s\u00a0\u200b\-\–\—]*foundation/i;

  const yearOneCopy = JSON.stringify({
    YEAR_ONE_HERO,
    HEADLINE_STATS,
    MAJOR_HIGHLIGHTS,
    GRANT_AND_QVAC,
  });
  assert.ok(!prohibited.test(yearOneCopy), 'Year One copy must attribute the grant to Tether, not Tether Foundation');
  assert.ok(yearOneCopy.includes('QVAC Foundation'), 'QVAC Foundation attribution must remain preserved');

  // Scan authored source files across packages/web/src/{app,components,data} (excluding this test & giant JSON data)
  const srcRoot = path.resolve(import.meta.dirname, '..');
  const scanDirs = ['app', 'components', 'data'];
  const offenders: string[] = [];

  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (
        /\.(ts|tsx|js|jsx|mjs|mdx?)$/.test(entry.name) &&
        !entry.name.endsWith('.test.ts') &&
        !entry.name.endsWith('.test.tsx')
      ) {
        const text = fs.readFileSync(full, 'utf8');
        if (prohibited.test(text)) {
          offenders.push(path.relative(srcRoot, full));
        }
      }
    }
  };

  for (const sub of scanDirs) {
    const dir = path.join(srcRoot, sub);
    if (fs.existsSync(dir)) walk(dir);
  }

  assert.deepEqual(offenders, [], `Authored web source must not use "Tether Foundation": ${offenders.join(', ')}`);
});
