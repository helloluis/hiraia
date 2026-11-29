const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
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
  for (const local of ['node test/electron.cjs', 'node test/local-walk.cjs', 'node test/offline-native.cjs']) {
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
  for (const job of [yaml.split('  complete-set:')[0], yaml.split('  complete-set:')[1]]) {
    const restore = job.indexOf('git fetch --no-tags --force origin "+refs/tags/${GITHUB_REF_NAME}:refs/tags/${GITHUB_REF_NAME}"');
    assert.ok(restore >= 0 && restore < job.indexOf('checkin.py tag-review --ref'));
  }
  assert.ok(yaml.indexOf('checkin.py tag-review') < yaml.indexOf('npm ci'));
  assert.match(yaml, /working-directory: \$\{\{ runner.temp \}\}\/tala-desktop-web/);
  assert.match(yaml, /checkin.py fixture-workspace/);
  assert.match(yaml, /checkin-build-\*\.json/);
  assert.match(yaml, /scripts\/collect.cjs "\$RUNNER_TEMP\/tala-flat" "\$RUNNER_TEMP\/tala-complete"/);
  assert.doesNotMatch(yaml, /git push|scripts\/stage-release.py|continue-on-error/);
});
test('the workflow restores the original annotated object after checkout overwrites the tag with a commit', () => {
  const yaml = fs.readFileSync(path.resolve(__dirname, '../../../.github/workflows/tala-desktop.yml'), 'utf8');
  const command = yaml.match(/^\s*(git fetch --no-tags --force origin[^\r\n]+)$/m)?.[1];
  assert.ok(command);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tala-tag-restore-')), source = path.join(dir, 'source'), target = path.join(dir, 'checkout');
  const git = (cwd, args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  try {
    fs.mkdirSync(source); fs.mkdirSync(target);
    git(source, ['init']); fs.writeFileSync(path.join(source, 'fixture.txt'), 'synthetic annotated-tag fixture\n');
    git(source, ['add', 'fixture.txt']);
    git(source, ['-c', 'user.name=Tala fixture', '-c', 'user.email=noreply@hiraia.org', 'commit', '-m', 'fixture']);
    const commit = git(source, ['rev-parse', 'HEAD']), name = 'tala-desktop-preview-fixture';
    git(source, ['-c', 'user.name=Tala fixture', '-c', 'user.email=noreply@hiraia.org', 'tag', '-a', name, '-m', 'Synthetic review annotation']);
    const annotation = git(source, ['rev-parse', 'refs/tags/' + name]);
    git(target, ['init']); git(target, ['remote', 'add', 'origin', source]);
    git(target, ['fetch', '--no-tags', 'origin', '+' + commit + ':refs/tags/' + name]);
    assert.equal(git(target, ['cat-file', '-t', 'refs/tags/' + name]), 'commit');
    execFileSync('bash', ['--noprofile', '--norc', '-e', '-o', 'pipefail', '-c', command], {
      cwd: target, env: { ...process.env, BASH_ENV: '', GITHUB_REF_NAME: name }, stdio: ['ignore', 'pipe', 'pipe'],
    });
    assert.equal(git(target, ['cat-file', '-t', 'refs/tags/' + name]), 'tag');
    assert.equal(git(target, ['rev-parse', 'refs/tags/' + name]), annotation);
    assert.equal(git(target, ['rev-parse', 'refs/tags/' + name + '^{}']), commit);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('runner paths initialize at step execution, never in unavailable job-level context', () => {
  const source = fs.readFileSync(path.resolve(__dirname, '../../../.github/workflows/tala-desktop.yml'), 'utf8').replace(/\r\n/g, '\n');
  // Deliberately bounded extraction of this workflow's two initializer blocks.
  // This is not a YAML parser: check-workflow.py/actionlint validates the complete
  // YAML schema and context rules without importing an undeclared JS dependency.
  const jobs = source.split('\njobs:\n')[1];
  assert.ok(jobs);
  const headers = [...jobs.matchAll(/^  ([a-z-]+):$/gm)];
  assert.deepEqual(headers.map(h => h[1]), ['native', 'complete-set']);
  for (const [index, header] of headers.entries()) {
    const name = header[1], job = jobs.slice(header.index, headers[index + 1]?.index);
    const environment = job.match(/^    env:\n([\s\S]+?)^    steps:\n/m)?.[1];
    assert.ok(environment);
    assert.doesNotMatch(environment, /\brunner\s*\./);
    const first = job.split('    steps:\n')[1].split('\n      - ').slice(0, 1)[0];
    assert.match(first, /^      - name: Initialize runner-local check-in paths\n/);
    assert.match(first, /^        working-directory: \.$/m);
    assert.match(first, /^        shell: bash$/m);
    const block = first.match(/^        run: \|\n([\s\S]+)$/m)?.[1];
    assert.ok(block);
    const run = block.split('\n').map(line => { assert.ok(!line || line.startsWith('          ')); return line.slice(10); }).join('\n');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tala-workflow-env-'));
    const output = path.join(dir, 'environment');
    try {
      execFileSync('bash', ['--noprofile', '--norc', '-e', '-o', 'pipefail', '-c', run], {
        cwd: dir, env: { ...process.env, BASH_ENV: '', RUNNER_TEMP: '/temporary runner/with spaces', GITHUB_ENV: output },
      });
      const values = Object.fromEntries(fs.readFileSync(output, 'utf8').trim().split(/\r?\n/).map(line => {
        const index = line.indexOf('='); return [line.slice(0, index), line.slice(index + 1)];
      }));
      assert.equal(values.HIRAIA_CHECKIN_REVIEW, '/temporary runner/with spaces/tala-checkin-review.json');
      assert.equal(values.HIRAIA_CHECKIN_OUTPUT, '/temporary runner/with spaces/tala-checkin-evidence');
      if (name === 'native') assert.equal(values.TALA_DESKTOP_FIXTURE_WORKSPACE, '/temporary runner/with spaces/tala-desktop-web');
      assert.match(environment, /^      HIRAIA_RELEASE_REF: \$\{\{ github.ref \}\}$/m);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
});
