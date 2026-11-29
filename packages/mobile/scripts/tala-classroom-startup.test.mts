/**
 * Regression: Hiraia 0.5.0 Candidate (versionCode 51) could not join a classic Tala 0.4.4 class.
 *
 * The release-candidate configuration (extra.voiceReleaseCandidate → V05_RC) made the root layout
 * skip startTelemetry(), and startTelemetry() is the only caller of initTala(): the Tala queue and
 * the Nearby event subscription never existed. A scanned class QR then failed on the missing queue
 * (shown as "That QR is not a Hiraia Tala class code."), and a typed code searched, found the
 * teacher, ignored it and gave up silently. An RC build may withhold telemetry uploads; it must
 * still start the classroom.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { build, type Plugin } from 'esbuild';

const layoutSource = readFileSync(new URL('../src/app/_layout.tsx', import.meta.url), 'utf8');

/** The root layout's effect that starts telemetry (and with it the classroom), as written. */
function startupEffect(): string {
  const file = ts.createSourceFile('_layout.tsx', layoutSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let found: string | undefined;
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'useEffect') {
      const callback = node.arguments[0];
      if (callback && (ts.isArrowFunction(callback) || ts.isFunctionExpression(callback)) &&
          /\bstartTelemetry\b/.test(callback.getText(file))) found = callback.getText(file);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  assert.ok(found, 'the root layout starts telemetry from an effect');
  return ts.transpile(`globalThis.effect = ${found};`, { target: ts.ScriptTarget.ES2022 });
}

/** Run that effect once, as React would after profiles load, for one build configuration. */
function launch(releaseCandidate: boolean) {
  const calls: unknown[][] = [];
  const context = vm.createContext({
    V05_RC: releaseCandidate,
    profileGateReady: true,
    profiles: { ready: true, hasChoice: true, choosing: false, requiresChoice: false },
    startTelemetry: (...args: unknown[]) => {
      calls.push(args);
      return () => {};
    },
  });
  vm.runInContext(startupEffect(), context);
  vm.runInContext('globalThis.effect()', context);
  return calls;
}

test('an RC-configured build (the shipped 0.5.0 Candidate) still starts the classroom, withholding uploads only', () => {
  const calls = launch(true);
  assert.equal(calls.length, 1, 'startTelemetry() must run: it is the only caller of initTala()');
  // JSON, not deepEqual: the options object comes from the vm context's realm.
  assert.equal(JSON.stringify(calls[0][0]), JSON.stringify({ uploads: false }));
});

test('a non-RC build starts telemetry with uploads, as every earlier release did', () => {
  const calls = launch(false);
  assert.equal(calls.length, 1);
  const options = (calls[0][0] ?? {}) as { uploads?: boolean };
  assert.notEqual(options.uploads, false);
});

// ---- startTelemetry() itself, bundled with its device and network edges stubbed ----

const temp = mkdtempSync(path.join(tmpdir(), 'hiraia-classroom-startup-'));
process.on('exit', () => rmSync(temp, { recursive: true, force: true }));
const coreTs = path.resolve(import.meta.dirname, '../src/telemetry/core.ts');
const stubs: Record<string, string> = {
  'react-native': `
    const listeners = [];
    export const AppState = { currentState: 'active', addEventListener(_t, fn) { listeners.push(fn); return { remove() {} }; } };
    globalThis.appStateChange = (s) => { AppState.currentState = s; for (const fn of listeners) fn(s); };
    export const Platform = { OS: 'android', Version: 36 };`,
  'expo-device': `export const supportedCpuArchitectures = ['arm64-v8a']; export const totalMemory = 3e9;`,
  '../profiles': `
    export const initializeProfiles = async () => {};
    export const profileTelemetry = () => ({ profile_kind: 'guest' });
    export const profileSnapshot = () => ({ ready: true, profiles: [], activeId: 'guest' });`,
  '../platform/telemetryRequest': `export const telemetryRequest = (...a) => { globalThis.log.requests++; throw new Error('no network in tests'); };`,
  '../config/appVersion': `export const APP_VERSION = '0.5.0'; export const APP_BUILD = '51';`,
  '../config/version': `export const HIRAIAPEDIA_VERSION = '1.5';`,
  '../generated/cardsIndex.generated.json': `export default { dbVersion: 'test' };`,
  './repository': `export async function openRepository() { return globalThis.repo; }`,
  './core': `
    export * from ${JSON.stringify(coreTs)};
    export class Outbox {
      constructor() {}
      enqueue() {}
      async drainWrites() {}
      async flush() { globalThis.log.flushes++; }
    }`,
  '../tala': `
    export async function initTala(options) { globalThis.log.initTala.push(options); return () => {}; }
    export function teacherTrack() {}
    export async function drainTeacherWrites() {}
    export async function setTalaEnabled() {}`,
  '../updates/ota': `export const otaTelemetry = () => ({});`,
  '../assessment/reporting': `
    export const assessmentReport = () => null;
    export class AssessmentReportQueue { constructor() {} offer() {} async flush() { globalThis.log.assessmentFlushes++; } }`,
};
const stubPlugin: Plugin = {
  name: 'telemetry-stubs',
  setup(b) {
    b.onResolve({ filter: /.*/ }, (args) =>
      Object.hasOwn(stubs, args.path) && (args.importer.endsWith(path.join('telemetry', 'index.ts')) || !args.path.startsWith('.'))
        ? { path: args.path, namespace: 'stub' }
        : undefined
    );
    b.onLoad({ filter: /.*/, namespace: 'stub' }, (args) => ({ contents: stubs[args.path], loader: 'js', resolveDir: temp }));
  },
};
let bundles = 0;
async function telemetryModule() {
  const outfile = path.join(temp, `telemetry-${bundles++}.cjs`);
  await build({
    entryPoints: [path.resolve(import.meta.dirname, '../src/telemetry/index.ts')],
    outfile, bundle: true, platform: 'node', format: 'cjs', plugins: [stubPlugin], logLevel: 'silent',
  });
  return createRequire(import.meta.url)(outfile) as typeof import('../src/telemetry/index');
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

test('startTelemetry({ uploads: false }) initialises the classroom and sends nothing', async () => {
  (globalThis as any).log = { requests: 0, flushes: 0, assessmentFlushes: 0, initTala: [] };
  (globalThis as any).repo = { installationId: 'install-0123456789abcdef', isEnabled: async () => true };
  const telemetry = await telemetryModule();
  const stop = (telemetry.startTelemetry as (o?: { uploads?: boolean }) => () => void)({ uploads: false });
  try {
    await settle();
    (globalThis as any).appStateChange('background');
    (globalThis as any).appStateChange('active');
    await settle();
    const log = (globalThis as any).log;
    assert.equal(log.initTala.length, 1, 'initTala() runs: the Tala queue and Nearby subscription exist');
    assert.equal(log.initTala[0].installationId, 'install-0123456789abcdef');
    assert.equal(log.initTala[0].enabled, true);
    assert.equal(log.flushes + log.assessmentFlushes + log.requests, 0, 'an RC build uploads nothing');
  } finally {
    stop(); // clears the 30 s flush interval even when an assertion fails
  }
});

test('startTelemetry() with no options keeps uploading, as before', async () => {
  (globalThis as any).log = { requests: 0, flushes: 0, assessmentFlushes: 0, initTala: [] };
  (globalThis as any).repo = { installationId: 'install-0123456789abcdef', isEnabled: async () => true };
  const telemetry = await telemetryModule();
  const stop = telemetry.startTelemetry();
  try {
    await settle();
    const log = (globalThis as any).log;
    assert.equal(log.initTala.length, 1);
    assert.ok(log.assessmentFlushes > 0, 'the default start still flushes');
  } finally {
    stop();
  }
});
