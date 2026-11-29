const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { load } = require('js-yaml');
for (const eol of ['LF', 'CRLF']) test(`production tag and prior native-local success are required (${eol} checkout)`, () => {
  const source = fs.readFileSync(path.resolve(__dirname, '../../../.github/workflows/tala-desktop.yml'), 'utf8').replace(/\r\n/g, '\n');
  const checkout = eol === 'CRLF' ? source.replace(/\n/g, '\r\n') : source;
  const yaml = checkout.replace(/\r\n/g, '\n');
  const step = yaml.match(/- name: Intentional bounded production synthetic verification\n([\s\S]+?)\n      - name:/)?.[1];
  assert.ok(step);
  assert.match(step, /^        if: startsWith\(github\.ref_name, 'tala-desktop-preview-production-'\)$/m);
  assert.doesNotMatch(step, /always\(\)|continue-on-error/);
  assert.equal((yaml.match(/node test\/production-ai\.cjs/g) || []).length, 1);
  const index = yaml.indexOf('- name: Intentional bounded production synthetic verification');
  for (const local of ['node test/electron.cjs', 'node test/local-walk.cjs']) {
    assert.ok(yaml.indexOf(local) < index);
    assert.ok(yaml.lastIndexOf(local) < index);
  }
  const eligible = tag => tag.startsWith('tala-desktop-preview-production-');
  for (const tag of ['main', 'feature/desktop', 'tala-v1-demo.21', 'tala-desktop-preview-3', 'tala-desktop-preview-failure-3']) assert.equal(eligible(tag), false);
  assert.equal(eligible('tala-desktop-preview-production-1'), true);
  assert.match(yaml, /retention-days: 3/);
});
test('both jobs gate full source on explicit annotated owner review; fixture projection stays separate', () => {
  const yaml = fs.readFileSync(path.resolve(__dirname, '../../../.github/workflows/tala-desktop.yml'), 'utf8').replace(/\r\n/g, '\n');
  assert.doesNotMatch(yaml, /sparse-checkout|--rights-reviewed|--triggers-reviewed|workflow_dispatch:|pull_request:/);
  assert.equal((yaml.match(/fetch-depth: 0/g) || []).length, 2);
  assert.equal((yaml.match(/checkin.py tag-review --ref/g) || []).length, 2);
  assert.ok(yaml.indexOf('checkin.py tag-review') < yaml.indexOf('npm ci'));
  assert.match(yaml, /working-directory: \$\{\{ runner.temp \}\}\/tala-desktop-web/);
  assert.match(yaml, /checkin.py fixture-workspace/);
  assert.match(yaml, /checkin-build-\*\.json/);
  assert.match(yaml, /scripts\/collect.cjs "\$RUNNER_TEMP\/tala-flat" "\$RUNNER_TEMP\/tala-complete"/);
  assert.doesNotMatch(yaml, /git push|scripts\/stage-release.py|continue-on-error/);
});
test('runner paths initialize at step execution, never in unavailable job-level context', () => {
  const source = fs.readFileSync(path.resolve(__dirname, '../../../.github/workflows/tala-desktop.yml'), 'utf8');
  const workflow = load(source);
  for (const [name, job] of Object.entries(workflow.jobs)) {
    for (const value of Object.values(job.env || {})) assert.doesNotMatch(String(value), /\brunner\s*\./);
    const first = job.steps[0];
    assert.equal(first.name, 'Initialize runner-local check-in paths');
    assert.equal(first['working-directory'], '.');
    assert.equal(first.shell, 'bash');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tala-workflow-env-'));
    const output = path.join(dir, 'environment');
    try {
      execFileSync('bash', ['--noprofile', '--norc', '-e', '-o', 'pipefail', '-c', first.run], {
        cwd: dir, env: { ...process.env, BASH_ENV: '', RUNNER_TEMP: '/temporary runner/with spaces', GITHUB_ENV: output },
      });
      const values = Object.fromEntries(fs.readFileSync(output, 'utf8').trim().split(/\r?\n/).map(line => {
        const index = line.indexOf('='); return [line.slice(0, index), line.slice(index + 1)];
      }));
      assert.equal(values.HIRAIA_CHECKIN_REVIEW, '/temporary runner/with spaces/tala-checkin-review.json');
      assert.equal(values.HIRAIA_CHECKIN_OUTPUT, '/temporary runner/with spaces/tala-checkin-evidence');
      if (name === 'native') assert.equal(values.TALA_DESKTOP_FIXTURE_WORKSPACE, '/temporary runner/with spaces/tala-desktop-web');
      assert.equal(job.env.HIRAIA_RELEASE_REF, '${{ github.ref }}');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
});
