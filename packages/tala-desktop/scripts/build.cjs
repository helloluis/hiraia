// One native build produces one installer + one manifest. The collection step
// refuses anything except the complete set from exactly the same source tree.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const pkg = require('../package.json');
const checkin = require('./checkin.cjs');
const root = path.resolve(__dirname, '..');
process.chdir(root);
const platform = process.argv[2];
const arch = process.argv[3];
if (!['win32:x64', 'darwin:arm64', 'darwin:x64'].includes(`${platform}:${arch}`)) throw new Error('Usage: npm run build -- win32 x64 | darwin arm64 | darwin x64');
if (platform === 'darwin' && process.platform !== 'darwin') throw new Error('DMGs must be built on native macOS');
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const sourceCommit = git('rev-parse', 'HEAD');
// Full-tree review + fresh remote SHA before metadata writes or builder loading.
const proof = checkin.beginBuild(`build-${platform}-${arch}`, sourceCommit);
// Bundle the local reader only after the full-source gate. No installer contains teaching PDFs/PPTX.
execFileSync(process.execPath, [path.join(__dirname, 'build-offline.cjs')], {stdio:'inherit'});
// This test loads the real generated contracts. Keep it mandatory after their
// generation and before metadata writes or loading any native packager.
execFileSync(process.execPath, ['--test', path.join(root, 'test/postbuild/offline-runtime.test.cjs')], {stdio:'inherit'});
const dirty = false; // common verify rejects any tracked/untracked/hidden source
const { build, Platform, Arch } = require('electron-builder');
const config = require('../electron-builder.cjs');
const release = process.env.TALA_RELEASE_TAG || `preview-${sourceCommit.slice(0, 12)}`;
if (!/^(tala-v1-demo\.\d+|tala-desktop-preview-[a-zA-Z0-9.-]+|preview-[a-zA-Z0-9.-]+)$/.test(release)) throw new Error('Invalid release tag');
if (process.env.CI && proof.remote.ref !== `refs/tags/${release}`) throw new Error('CI release metadata must match the verified tag');
// Each production release gets a monotonically increasing native version without
// a separate version bump in source; all matrix jobs use the same release tag.
const version = release.startsWith('tala-v1-demo.') ? `${pkg.version.split('.').slice(0,2).join('.')}.${release.split('.').pop()}` : pkg.version;
const meta = { schemaVersion: 1, version, release, sourceCommit, sourceDirty: dirty,
  buildTime: new Date().toISOString(), electron: pkg.devDependencies.electron,
  hostedOrigin: 'https://tala.hiraia.org', platform, arch,
  signing: platform === 'darwin' ? 'ad-hoc; not notarized' : 'unsigned' };
fs.writeFileSync('build-meta.json', JSON.stringify(meta, null, 2) + '\n');
// Explicitly forbid automatic credential discovery/publishing.
process.env.CSC_IDENTITY_AUTO_DISCOVERY = 'false';
delete process.env.CSC_LINK; delete process.env.WIN_CSC_LINK;
const target = platform === 'darwin' ? Platform.MAC : Platform.WINDOWS;
build({ projectDir: root, targets: target.createTarget(platform === 'darwin' ? 'dmg' : 'nsis', arch === 'arm64' ? Arch.arm64 : Arch.x64),
  publish: 'never', config: { ...config, extraMetadata: { version } } }).then(files => {
  const installers = files.filter(file => file.endsWith(platform === 'darwin' ? '.dmg' : '.exe'));
  if (installers.length !== 1) throw new Error('Expected exactly one installer');
  const file = installers[0];
  const bytes = fs.readFileSync(file);
  const manifest = { ...meta, file: path.basename(file), bytes: bytes.length,
    sha256: crypto.createHash('sha256').update(bytes).digest('hex') };
  const manifestPath = path.join('dist', `manifest-${platform}-${arch}.json`);
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  checkin.finish(proof, [file, manifestPath], 'Installer produced and locally hashed; native install/feature checks run later and are required by complete-set collection.');
  console.log(JSON.stringify(manifest));
}).catch(error => { console.error(error); process.exit(1); });
