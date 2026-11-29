const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const checkin = require('../scripts/checkin.cjs');
const root = path.resolve(__dirname, '..');

test('direct electron-builder hook refuses to package without the reviewed wrapper', () => {
  assert.throws(() => checkin.beforePack({ packager: { projectDir: root } }), /Use npm run build/);
  assert.equal(require('../electron-builder.cjs').beforePack, checkin.beforePack);
});

test('build and collection CLIs reject absent review before any artifact write or builder loading', () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'tala-gate-rejected-'));
  const env = { ...process.env, HIRAIA_CHECKIN_OUTPUT: path.join(temporary, 'evidence') };
  delete env.HIRAIA_CHECKIN_REVIEW;
  delete env.HIRAIA_RELEASE_REF;
  try {
    const before = fs.existsSync(path.join(root, 'build-meta.json')) ? fs.readFileSync(path.join(root, 'build-meta.json')) : null;
    for (const argv of [['scripts/build.cjs', 'win32', 'x64'], ['scripts/collect.cjs', temporary, path.join(temporary, 'complete')]]) {
      const result = spawnSync(process.execPath, argv, { cwd: root, env, encoding: 'utf8', timeout: 60000 });
      assert.equal(result.status, 1);
      assert.match(result.stderr, /Desktop check-in: (Dirty release tree|Set HIRAIA_CHECKIN_REVIEW|Hidden\/skip-worktree)/);
      assert.doesNotMatch(result.stderr, /Cannot find module|electron-builder.*version=/);
    }
    assert.equal(fs.existsSync(path.join(temporary, 'complete')), false);
    assert.equal(fs.existsSync(path.join(temporary, 'evidence')), false);
    const after = fs.existsSync(path.join(root, 'build-meta.json')) ? fs.readFileSync(path.join(root, 'build-meta.json')) : null;
    assert.deepEqual(after, before);
  } finally { fs.rmSync(temporary, { recursive: true, force: true }); }
});
