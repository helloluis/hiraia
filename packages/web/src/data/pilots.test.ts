import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PILOT_SITES, pilotBySlug } from './pilots';

const repo = new URL('../../../../', import.meta.url);
const publicDir = new URL('packages/web/public/', repo);
// `pdftotext -layout` of the published web copy (docs/pilots/README.md records how it was made).
const reportText = readFileSync(new URL('docs/pilots/cornelio-lintawagin-report.layout.txt', repo), 'utf8');

/** Pull one cohort's section (A./B. heading up to the next lettered heading) out of the report text. */
function section(name: string): string {
  const heading = reportText.match(new RegExp(`^[ \\t]*[A-Z]\\.[ \\t]*Grade 4 ${name}[ \\t]*$`, 'm'));
  const start = heading ? heading.index! + heading[0].length : -1;
  assert.ok(start >= 0, `report section for ${name} not found`);
  const rest = reportText.slice(start);
  const next = rest.search(/^[ \t]*[A-Z]\.[ \t]*(Grade 4|Conclusion)/m);
  return next >= 0 ? rest.slice(0, next) : rest;
}

function row(text: string, label: string): number[] {
  const match = text.match(new RegExp(`^\\s*${label}\\s+([\\d.\\s]+)$`, 'm'));
  assert.ok(match, `row ${label} not found`);
  return match[1]!.trim().split(/\s+/).map(Number);
}

test('every published cohort matches the school report exactly', () => {
  const site = pilotBySlug('cornelio-lintawagin');
  assert.ok(site?.results);
  assert.deepEqual(site.results.cohorts.map((c) => c.section), ['Bukayagan', 'Binlawan']);
  for (const cohort of site.results.cohorts) {
    const text = section(cohort.section);
    const learners = text.match(/Total No\. of Participants?:\s*(\d+)\s+Learners/);
    assert.equal(Number(learners?.[1]), cohort.learners, `${cohort.section} learners`);
    // Table columns: total items, highest, lowest, mean, mean percentage score.
    const [preItems, preHigh, preLow, preMean, preMps] = row(text, 'Pre-test');
    const [postItems, postHigh, postLow, postMean, postMps] = row(text, 'Post test');
    const [, , gainMean, gainMps] = row(text, 'Gain');
    assert.equal(preItems, cohort.testItems);
    assert.equal(postItems, cohort.testItems);
    assert.deepEqual(cohort.pre, { mean: preMean, mps: preMps, highest: preHigh, lowest: preLow });
    assert.deepEqual(cohort.post, { mean: postMean, mps: postMps, highest: postHigh, lowest: postLow });
    assert.deepEqual(cohort.reportedGain, { meanPoints: gainMean, mpsPoints: gainMps });
    assert.match(text, /four-week utilization/);
    assert.equal(cohort.weeksOfUse, 4);
  }
});

test('reported gains are internally consistent and MPS is shown as reported', () => {
  for (const site of PILOT_SITES) {
    for (const c of site.results?.cohorts ?? []) {
      const close = (a: number, b: number, eps: number) => Math.abs(a - b) <= eps;
      assert.ok(close(c.post.mean - c.pre.mean, c.reportedGain.meanPoints, 0.005), `${c.id} mean gain`);
      assert.ok(close(c.post.mps - c.pre.mps, c.reportedGain.mpsPoints, 0.005), `${c.id} MPS gain`);
      // Rounded means do not reproduce every MPS exactly; the page must use the reported value.
      for (const t of [c.pre, c.post]) {
        assert.ok(close((t.mean / c.testItems) * 100, t.mps, 0.05), `${c.id} MPS near mean/items`);
        assert.ok(t.lowest <= t.mean && t.mean <= t.highest && t.highest <= c.testItems);
      }
    }
  }
});

test('results stay per cohort and per school: no pooled headline, no mixing of sites', () => {
  for (const site of PILOT_SITES) {
    if (!site.results) {
      assert.ok(site.pendingNote, `${site.slug} must say results are pending`);
      continue;
    }
    assert.equal(Object.keys(site.results).sort().join(','), 'cohorts,framing,limitations,report');
    assert.match(site.results.framing, /School-reported pre-\/post-test results after four weeks of Hiraia use/);
    assert.ok(site.results.limitations.some((l) => /no comparison group/.test(l)));
  }
  const withResults = PILOT_SITES.filter((s) => s.results).map((s) => s.slug);
  assert.deepEqual(withResults, ['cornelio-lintawagin']);
  const banned = /statistically significant|proven|caus(e|ed|al)|guarantee/i;
  for (const site of PILOT_SITES) assert.doesNotMatch(JSON.stringify(site), banned);
});

test('the downloadable report is the exact published file', () => {
  for (const site of PILOT_SITES) {
    const report = site.results?.report;
    if (!report) continue;
    assert.ok(report.href.startsWith('/pilots/reports/') && report.href.endsWith(`/${report.filename}`));
    const bytes = readFileSync(new URL(report.href.slice(1), publicDir));
    assert.equal(bytes.length, report.bytes);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), report.sha256);
    assert.equal(bytes.subarray(0, 5).toString('latin1'), '%PDF-');
  }
});

test('sites are unique, dated and their photos exist as published files', () => {
  assert.equal(new Set(PILOT_SITES.map((s) => s.slug)).size, PILOT_SITES.length);
  for (const site of PILOT_SITES) {
    assert.match(site.slug, /^[a-z0-9-]+$/);
    assert.match(site.launched.date, /^2026-\d\d-\d\d$/);
    for (const photo of site.photos) {
      assert.ok(existsSync(new URL(photo.src.slice(1), publicDir)), photo.src);
      assert.ok(photo.alt.length > 20 && photo.caption && photo.source);
    }
  }
});
