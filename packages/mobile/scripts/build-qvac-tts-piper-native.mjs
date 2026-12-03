#!/usr/bin/env node
/**
 * Build the qvac-tts-piper native runner for the app's Android architectures.
 *
 * The runner is the Bare addon that synthesizes the Piper voices inside the QVAC worker. It is
 * compiled from packages/qvac-tts-piper-native against three things this app already pins:
 *   - the Bare headers for the Bare version inside react-native-bare-kit,
 *   - that package's own libbare-kit.so, so every Bare symbol is resolved at link time,
 *   - the C API headers of the ONNX Runtime Android release the APK ships.
 * Outputs go to packages/qvac-tts-piper-native/prebuilds/android-{arm64,x64}/ (not in Git),
 * where the QVAC bundler and bare-link pick them up during prebuild.
 *
 *   node scripts/build-qvac-tts-piper-native.mjs           verify, and build when stale
 *   node scripts/build-qvac-tts-piper-native.mjs --check   verify only; non-zero when stale
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const pin = require('../native/qvac-tts-piper-native.json');
const mobile = path.resolve(import.meta.dirname, '..');
const root = path.resolve(mobile, '../..');
const source = path.join(root, 'packages/qvac-tts-piper-native');
const cache = path.join(root, 'build/qvac-tts-piper-native');
const manifestPath = path.join(cache, 'manifest.json');
const ADDON = 'qvac-tts-piper-native.bare';
// Bare host name -> Android ABI, with the ELF machine each output must have.
const TARGETS = { 'android-arm64': { abi: 'arm64-v8a', machine: 183 }, 'android-x64': { abi: 'x86_64', machine: 62 } };
const SOURCES = ['native/binding.cc', 'native/decoder.h', 'CMakeLists.txt', 'package.json'];

const digest = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
const fileDigest = (file) => digest(fs.readFileSync(file));

function bareKit() {
  const dir = path.dirname(require.resolve('react-native-bare-kit/package.json', { paths: [mobile] }));
  const version = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version;
  if (version !== pin.bareKit) {
    throw new Error(`react-native-bare-kit is ${version}, pinned ${pin.bareKit}: review bareHeaders and bareKitLibs in native/qvac-tts-piper-native.json`);
  }
  const libs = {};
  for (const { abi } of Object.values(TARGETS)) {
    const lib = path.join(dir, 'android/libs/bare-kit/jni', abi, 'libbare-kit.so');
    if (fileDigest(lib) !== pin.bareKitLibs[abi]) throw new Error(`Unpinned libbare-kit.so for ${abi}`);
    libs[abi] = lib;
  }
  return libs;
}

/** Everything the outputs depend on. A change to any of it makes the cached build stale. */
function inputs() {
  bareKit();
  return { pin, sources: Object.fromEntries(SOURCES.map((name) => [name, fileDigest(path.join(source, name))])) };
}

function assertElf(bytes, machine, name) {
  if (bytes.length < 20 || bytes.toString('hex', 0, 4) !== '7f454c46' || bytes[4] !== 2 || bytes[5] !== 1 ||
      bytes.readUInt16LE(18) !== machine) {
    throw new Error(`${name}: not a 64-bit ELF library for the expected Android architecture`);
  }
}

function verified() {
  if (!fs.existsSync(manifestPath)) throw new Error('qvac-tts-piper native runner has not been built');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (JSON.stringify(manifest.inputs) !== JSON.stringify(inputs())) throw new Error('qvac-tts-piper native runner inputs changed');
  for (const [host, { machine }] of Object.entries(TARGETS)) {
    const file = path.join(source, 'prebuilds', host, ADDON);
    if (!fs.existsSync(file)) throw new Error(`Missing ${host} native runner`);
    const bytes = fs.readFileSync(file);
    assertElf(bytes, machine, `${host}/${ADDON}`);
    if (digest(bytes) !== manifest.files?.[host]) throw new Error(`${host} native runner differs from its build manifest`);
  }
  return manifest;
}

function onnxruntimeHeaders(work) {
  const name = `onnxruntime-android-${pin.onnxruntimeAndroid}.aar`;
  const aar = path.join(work, name);
  if (!fs.existsSync(aar) || fileDigest(aar) !== pin.onnxruntimeAarSha256) {
    // Prefer the copy Gradle already resolved for this build; otherwise fetch the same release.
    const homes = [process.env.GRADLE_USER_HOME, path.join(os.homedir(), '.gradle')].filter(Boolean);
    let found;
    for (const home of homes) {
      const base = path.join(home, 'caches/modules-2/files-2.1/com.microsoft.onnxruntime/onnxruntime-android', pin.onnxruntimeAndroid);
      if (!fs.existsSync(base)) continue;
      for (const dir of fs.readdirSync(base)) {
        const candidate = path.join(base, dir, name);
        if (fs.existsSync(candidate) && fileDigest(candidate) === pin.onnxruntimeAarSha256) found = candidate;
      }
    }
    if (found) fs.copyFileSync(found, aar);
    else {
      execFileSync('curl', ['--fail', '--silent', '--show-error', '--location', '--max-time', '300', '--output', aar,
        `https://repo.maven.apache.org/maven2/com/microsoft/onnxruntime/onnxruntime-android/${pin.onnxruntimeAndroid}/${name}`], { stdio: 'inherit' });
    }
  }
  if (fileDigest(aar) !== pin.onnxruntimeAarSha256) throw new Error('ONNX Runtime Android archive does not match its pin');
  const out = path.join(work, 'onnxruntime');
  fs.rmSync(out, { recursive: true, force: true });
  execFileSync('unzip', ['-q', '-o', aar, 'headers/*', '-d', out], { stdio: 'inherit' });
  const header = path.join(out, 'headers/onnxruntime_c_api.h');
  if (!fs.existsSync(header)) throw new Error('ONNX Runtime archive has no C API header');
  return path.dirname(header);
}

function build() {
  const kitLibs = bareKit();
  const sdk = process.env.ANDROID_HOME || path.join(os.homedir(), 'Library/Android/sdk');
  const ndk = path.join(sdk, 'ndk', pin.ndk);
  if (!fs.existsSync(ndk)) throw new Error(`Install Android NDK ${pin.ndk} in ${sdk} first`);
  const work = path.join(cache, 'work');
  const toolchain = path.join(work, 'toolchain');
  fs.mkdirSync(toolchain, { recursive: true });
  const run = (command, args, cwd = work) => execFileSync(command, args, { cwd, stdio: 'inherit' });
  if (!fs.existsSync(path.join(toolchain, 'package.json'))) {
    fs.writeFileSync(path.join(toolchain, 'package.json'), JSON.stringify({ name: 'qvac-tts-piper-native-toolchain', private: true }) + '\n');
  }
  run('npm', ['install', '--prefix', toolchain, '--ignore-scripts', '--no-audit', '--no-fund', '--save-exact',
    `cmake-bare@${pin.cmakeBare}`, `bare-headers@${pin.bareHeaders}`]);
  const modules = path.join(toolchain, 'node_modules');
  for (const [name, version] of [['cmake-bare', pin.cmakeBare], ['bare-headers', pin.bareHeaders]]) {
    if (JSON.parse(fs.readFileSync(path.join(modules, name, 'package.json'), 'utf8')).version !== version) {
      throw new Error(`Wrong ${name} version in the toolchain`);
    }
  }
  const ortHeaders = onnxruntimeHeaders(work);
  const staging = path.join(work, 'prebuilds');
  fs.rmSync(staging, { recursive: true, force: true });
  const files = {};
  for (const [host, { abi, machine }] of Object.entries(TARGETS)) {
    const dir = path.join(work, `build-${host}`);
    fs.rmSync(dir, { recursive: true, force: true });
    run('cmake', ['-S', source, '-B', dir, '-G', 'Ninja', '-DCMAKE_BUILD_TYPE=Release',
      `-DCMAKE_TOOLCHAIN_FILE=${path.join(ndk, 'build/cmake/android.toolchain.cmake')}`,
      `-DANDROID_ABI=${abi}`, `-DANDROID_PLATFORM=${pin.androidPlatform}`, '-DANDROID_STL=c++_shared',
      '-DCMAKE_FIND_ROOT_PATH_MODE_PACKAGE=BOTH', `-DCMAKE_PREFIX_PATH=${modules}`,
      `-DPIPER_CMAKE_BARE=${modules}`, `-DPIPER_BARE_HEADERS=${path.join(modules, 'bare-headers/include')}`,
      `-DPIPER_ORT_HEADERS=${ortHeaders}`, `-DPIPER_BARE_KIT_LIB=${kitLibs[abi]}`]);
    run('cmake', ['--build', dir, '--parallel', '2']);
    run('cmake', ['--install', dir, '--prefix', staging]);
    const built = path.join(staging, host, ADDON);
    const bytes = fs.readFileSync(built);
    assertElf(bytes, machine, `${host}/${ADDON}`);
    const target = path.join(source, 'prebuilds', host);
    fs.mkdirSync(target, { recursive: true });
    fs.copyFileSync(built, path.join(target, ADDON));
    files[host] = digest(bytes);
  }
  fs.writeFileSync(manifestPath, JSON.stringify({ inputs: inputs(), files, builtAt: new Date().toISOString() }, null, 2) + '\n');
  return verified();
}

let manifest;
try {
  manifest = verified();
  console.log('qvac-tts-piper native runner: verified');
} catch (error) {
  if (process.argv.includes('--check')) {
    console.error(`qvac-tts-piper native runner: ${error.message}`);
    process.exit(1);
  }
  console.log(`qvac-tts-piper native runner: ${error.message}; building`);
  manifest = build();
}
for (const [host, sha256] of Object.entries(manifest.files)) console.log(`  ${host}  ${sha256}`);
