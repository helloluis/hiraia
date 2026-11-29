// The Python adapter uses the coordinator-owned common gate. No bypass flag.
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const root = path.resolve(__dirname, '../../..');
const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
let activeBuild;
function run(args) {
  return JSON.parse(execFileSync(python, [path.join(__dirname, 'checkin.py'), ...args], {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], timeout: 120000,
  }));
}
function prepare(operation, commit) {
  return run(['prepare', '--operation', operation, '--expected-commit', commit]);
}
function beginBuild(operation, commit) {
  activeBuild = prepare(operation, commit);
  return activeBuild;
}
function beforePack(context) {
  if (!activeBuild || path.resolve(context.packager.projectDir) !== path.resolve(__dirname, '..')) {
    throw new Error('Use npm run build with the reviewed source gate; direct electron-builder invocation is not supported');
  }
  run(['verify', '--expected-commit', activeBuild.commit]);
}
function finish(proof, artifacts, verification) {
  return run(['finish', '--preflight', proof.preflightPath, '--output', proof.receiptPath,
    '--verification', verification, ...artifacts.flatMap(file => ['--artifact', path.resolve(file)])]);
}
function fixturePaths() {
  if (!process.env.TALA_DESKTOP_FIXTURE_WORKSPACE) return {
    web: path.resolve(__dirname, '../../tala-web'), tests: path.resolve(__dirname, '../test'),
  };
  return run(['fixture-verify', '--source', process.env.TALA_DESKTOP_FIXTURE_WORKSPACE]);
}
module.exports = { prepare, beginBuild, beforePack, finish, fixturePaths };
