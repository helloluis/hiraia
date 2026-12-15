import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { DOWNLOAD_PLATFORMS } from '../config/platforms';
import {
  CLOSING_QUOTE,
  CLOSING_SUPPORT_CTA,
  EARLY_CONCEPT_ASSETS,
  GRANT_AND_QVAC,
  HARDWARE_FEATURES,
  HEADLINE_STATS,
  MAJOR_HIGHLIGHTS,
  ORIGINAL_MAY_PITCH_SLIDES,
  PILOT_SITES,
  PLATFORMS_SHOWCASE,
  PRERELEASE_SCREENSHOTS,
  SCHOOL_REPORT_CARDS,
  SEP_PITCH_SLIDES,
  SUPPORT_RIBBON,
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
  '/year-one/reports/siay-grade-9-science-report-redacted.pdf':
    'ce298655560aec42e94a4eb0cefc73cb547be75e4005b19d74ec222d89dc910b',
};

test('four headline stats match Luis specs and reproducible 4-school learner-weighted relative improvement (+79%)', () => {
  assert.equal(HEADLINE_STATS.length, 4);
  assert.deepEqual(HEADLINE_STATS[0], { value: '300', label: 'Participating students' });
  assert.deepEqual(HEADLINE_STATS[1], { value: '150', label: 'Mobile phones donated by YGG' });
  assert.deepEqual(HEADLINE_STATS[2], { value: '5', label: 'Philippine pilot schools' });

  const cohorts = SCHOOL_REPORT_CARDS.flatMap((c) => c.cohorts);
  assert.equal(cohorts.length, 7, 'Expected 7 eligible section cohorts across 4 reporting schools');
  const totalN = cohorts.reduce((acc, c) => acc + c.learners, 0);
  assert.equal(totalN, 241, 'Expected N = 241 learners (29 + 28 + 32 + 49 + 32 + 34 + 37)');
  const preBar = cohorts.reduce((acc, c) => acc + c.learners * c.prePct, 0) / totalN;
  const postBar = cohorts.reduce((acc, c) => acc + c.learners * c.postPct, 0) / totalN;
  const relativeIncreasePct = ((postBar - preBar) / preBar) * 100;
  assert.equal(preBar.toFixed(1), '46.7', `Expected weighted pre average 46.7%, got ${preBar}`);
  assert.equal(postBar.toFixed(1), '83.8', `Expected weighted post average 83.8%, got ${postBar}`);
  assert.equal((postBar - preBar).toFixed(1), '37.1', `Expected +37.1 pp gain, got ${postBar - preBar}`);
  assert.equal(Math.round(relativeIncreasePct), 79, `Expected +79% relative gain, got ${relativeIncreasePct}`);

  // Independent cross-check from exact underlying score ratios normalized to each test denominator (25, 25, 40, 20, 30, 30, 30)
  const exactRatios = [
    { n: 29, max: 25, prePts: 193, postPts: 626 },
    { n: 28, max: 25, prePts: 344, postPts: 561 },
    { n: 32, max: 40, prePts: 636, postPts: 924 },
    { n: 49, max: 20, prePts: 459, postPts: 815 },
    { n: 32, max: 30, prePts: 552, postPts: 893 },
    { n: 34, max: 30, prePts: 464, postPts: 889 },
    { n: 37, max: 30, prePts: 549, postPts: 934 },
  ];
  const exactN = exactRatios.reduce((acc, r) => acc + r.n, 0);
  assert.equal(exactN, totalN);
  const exactPre = (exactRatios.reduce((acc, r) => acc + r.prePts / r.max, 0) / exactN) * 100;
  const exactPost = (exactRatios.reduce((acc, r) => acc + r.postPts / r.max, 0) / exactN) * 100;
  const exactRel = ((exactPost - exactPre) / exactPre) * 100;
  assert.equal(Math.round(exactRel), 79, `Expected exact ratio relative gain +79%, got ${exactRel}`);

  assert.deepEqual(HEADLINE_STATS[3], {
    value: '+79%',
    label: 'Average improvement in student exam scores',
  });
});

test('all five pilot sites are present (4 reported, 1 pending) and 4 durable redacted report PDFs match verified SHA-256 hashes', () => {
  assert.equal(PILOT_SITES.length, 5);
  assert.equal(PILOT_SITES.filter((s) => s.reportStatus === 'reported').length, 4);
  assert.equal(PILOT_SITES.filter((s) => s.reportStatus === 'pending').length, 1);

  assert.equal(SCHOOL_REPORT_CARDS.length, 4);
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
  assert.ok(!serialized.includes('voice-listener'), 'Unverified child photo must stay omitted');
  assert.ok(!/\b09\d{2}[-\s]?\d{3}[-\s]?\d{4}\b/.test(serialized), 'Philippine mobile numbers must not appear in public data');
  assert.ok(!serialized.includes('+85%') && !serialized.includes('138 learners'), 'Stale 3-school average must be updated to 4-school +79% / 241 learners');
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

test('Year One final improvements: Support ribbon, exact headings, distinct platform download links, and closing Support CTA', () => {
  assert.deepEqual(SUPPORT_RIBBON, {
    href: '/support',
    label: 'Support Hiraia!',
    ariaLabel: 'Support Hiraia',
  });
  assert.equal(YEAR_ONE_HERO.eyebrow, '2026 Retrospective');
  assert.equal(
    YEAR_ONE_HERO.lead,
    'With a research grant from Tether and the QVAC Foundation, we took Hiraia from an early prototype to classrooms across the Philippines, complete with our own Filipino and English offline voice models.',
  );
  assert.equal(
    `${YEAR_ONE_HERO.leadPrefix}${YEAR_ONE_HERO.leadGrantLinkLabel}${YEAR_ONE_HERO.leadSuffix}`,
    YEAR_ONE_HERO.lead,
  );
  assert.equal(YEAR_ONE_HERO.leadGrantLinkLabel, 'Tether and the QVAC Foundation');
  assert.equal(YEAR_ONE_HERO.leadGrantHref, '#grant-qvac');
  assert.ok(
    !GRANT_AND_QVAC.intro.includes('$') && !/\b18\s*(?:k|,000)\b/i.test(GRANT_AND_QVAC.intro),
    'Chapter 01 intro must not disclose a grant dollar amount',
  );
  const yearOnePublicFiles = [
    path.resolve(import.meta.dirname, '../app/year-one/page.tsx'),
    path.resolve(import.meta.dirname, '../components/year-one/YearOneClient.tsx'),
    path.resolve(import.meta.dirname, './year-one.ts'),
  ];
  for (const file of yearOnePublicFiles) {
    const text = fs.readFileSync(file, 'utf8');
    assert.ok(!/\$18\b|\b18k\b|18,000/i.test(text), `Public Year One file must not disclose grant amount: ${path.basename(file)}`);
  }
  const clmes = PILOT_SITES.find((s) => s.id === 'clmes');
  assert.ok(clmes?.photo, 'Oriental Mindoro (CLMES) pilot card must feature its mountain-backdrop launch photo');
  assert.equal(clmes.photo.src, '/dev-diary/cornelio-lintawagin-launch.jpg');
  assert.equal(CLOSING_SUPPORT_CTA.href, '/support');
  assert.equal(CLOSING_SUPPORT_CTA.lead, 'You can support Hiraia Year Two!');
  assert.equal(
    CLOSING_SUPPORT_CTA.body,
    'Help us grow our library of apps to include Reading, Math, and AI-powered Teaching Assistance, as well as expand our coverage to more schools.',
  );
  assert.ok(!CLOSING_SUPPORT_CTA.lead.includes('*') && !CLOSING_SUPPORT_CTA.body.includes('*'), 'No literal markdown asterisks');

  // Verify /support page copy updates and preserved CryptoDonate integration
  const supportPagePath = path.resolve(import.meta.dirname, '../app/support/page.tsx');
  const supportSrc = fs.readFileSync(supportPagePath, 'utf8');
  assert.ok(supportSrc.includes("title: 'Support Hiraia — help put learning within reach'"));
  assert.ok(supportSrc.includes('<h1>Help put learning within reach</h1>'));
  assert.ok(!supportSrc.includes('Help put science within reach'));
  const normalizedSupport = supportSrc.replace(/\s+/g, ' ');
  assert.ok(
    normalizedSupport.includes(
      'Five schools and over 300 students are now piloting Hiraia. Here is how to put it in more classrooms.',
    ),
  );
  assert.ok(
    normalizedSupport.includes(
      'Your help and support is how we can take the Hiraia concept from a simple passion project to a learning ecosystem within reach of every Filipino student.',
    ),
  );
  assert.ok(!normalizedSupport.includes('Four schools are already piloting Hiraia'));
  assert.ok(!normalizedSupport.includes('to a science tutor within reach of every Filipino student'));
  assert.ok(supportSrc.includes('<CryptoDonate />'), 'CryptoDonate funding widget must remain preserved');

  // Every platform panel links to its own official homepage download tab anchor
  assert.equal(PLATFORMS_SHOWCASE.length, 3);
  const validIds = new Set(DOWNLOAD_PLATFORMS.map((p) => p.id));
  const hrefs = new Set<string>();
  for (const plat of PLATFORMS_SHOWCASE) {
    assert.ok(validIds.has(plat.id), `Unknown platform id: ${plat.id}`);
    assert.equal(plat.downloadHref, `/#download-${plat.id}`);
    assert.ok(plat.downloadCta.length > 0);
    hrefs.add(plat.downloadHref);
  }
  assert.equal(hrefs.size, 3, 'Android, ChromeOS, and Windows panels must have distinct download destinations');
});

test('Chapter 04 hardware card removes duplicate 150 stat, provides 3 icon-paired feature groups, and keeps each blurb <= 25 words', () => {
  assert.equal(HARDWARE_FEATURES.length, 3);
  assert.deepEqual(
    HARDWARE_FEATURES.map((f) => ({ id: f.id, icon: f.icon, title: f.title })),
    [
      { id: 'zero-wifi', icon: 'wifi-off', title: 'Zero classroom Wi-Fi needed' },
      { id: 'shared-sets', icon: 'shared-phones', title: 'Shared classroom sets' },
      { id: 'tala-sync', icon: 'tala-sync', title: 'Offline Tala sync' },
    ],
  );

  for (const feature of HARDWARE_FEATURES) {
    const wsWords = feature.description.trim().split(/\s+/);
    const strictWords = feature.description.match(/[A-Za-z0-9’']+/g) ?? [];
    assert.ok(
      wsWords.length <= 25 && strictWords.length <= 25,
      `Hardware blurb "${feature.title}" exceeds 25 words: ws=${wsWords.length}, strict=${strictWords.length}`,
    );
    assert.ok(wsWords.length >= 15, `Hardware blurb "${feature.title}" should be fleshed out (got ${wsWords.length} words)`);
    assert.ok(!feature.description.includes('-'), `Avoid hyphenation to game word count in "${feature.title}"`);
    assert.ok(
      !/automatic(?:ally)?\s+sync|dashboard|encrypt|cloud\s+backup|turn\s+off\s+(?:wi-?fi|bluetooth)/i.test(
        feature.description,
      ),
      `Unverified or misleading claim in "${feature.title}": ${feature.description}`,
    );
  }

  const clientPath = path.resolve(import.meta.dirname, '../components/year-one/YearOneClient.tsx');
  const clientSrc = fs.readFileSync(clientPath, 'utf8');
  assert.ok(!clientSrc.includes('bigStatRow') && !clientSrc.includes('bigStatNum'), 'Duplicate 150 stat block must be removed from right hardware card');
  assert.ok(
    clientSrc.includes('150 donated phones put offline science into classrooms'),
    'Left-hand 150 donated phones headline must remain preserved',
  );
  assert.ok(clientSrc.includes('HARDWARE_FEATURES.map'), 'Right hardware card must render structured HARDWARE_FEATURES');
});
