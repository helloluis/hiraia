import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
const temp = mkdtempSync(path.join(tmpdir(), 'hiraia-profiles-'));
process.on('exit', () => rmSync(temp, { recursive: true, force: true }));
const shim = path.join(temp, 'storage.js');
writeFileSync(
  shim,
  `export default {getItem:async()=>globalThis.profileStorage??null,setItem:async(k,v)=>{if(globalThis.failWrite)throw Error('disk full');globalThis.profileStorage=v;}}`
);
const sessionShim = path.join(temp, 'session.js');
writeFileSync(sessionShim, `export const selectedProfileForSession=()=>globalThis.sessionProfile??null; export const confirmProfileForSession=(id)=>{globalThis.sessionProfile=id;};`);
let count = 0;
async function launch() {
  const outfile = path.join(temp, `profiles-${count++}.cjs`);
  await build({
    entryPoints: [path.resolve(import.meta.dirname, '../src/profiles/index.ts')],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    plugins: [{name:'profile-session-fixture', setup(b){b.onResolve({filter:/^\.\/session$/},()=>({path:sessionShim}));}}],
    alias: { '@react-native-async-storage/async-storage': shim },
  });
  return createRequire(import.meta.url)(outfile);
}
test('optional names stay local; stable profiles, duplicate names, Guest, and interrupted switches preserve identities', async () => {
  globalThis.profileStorage = null;
  globalThis.sessionProfile = null;
  let p = await launch();
  await p.initializeProfiles();
  assert.equal(p.profileSnapshot().choosing, true);
  assert.deepEqual(p.profileTelemetry(), { profile_kind: 'guest' });
  await p.selectProfile(null, ' Ana ');
  const first = JSON.parse(globalThis.profileStorage).activeId;
  assert.equal(p.profileSnapshot().activeId, 'guest', 'late old-runtime events must remain Guest');
  p = await launch();
  await p.initializeProfiles();
  assert.equal(p.activeProfile().name, 'Ana');
  assert.equal(p.needsProfileOnboarding(), true);
  assert.deepEqual(p.profileTelemetry(), { profile_kind: 'student', profile_id: first });
  assert.equal(JSON.stringify(p.profileTelemetry()).includes('Ana'), false);
  await p.finishProfileOnboarding();
  p = await launch();
  await p.initializeProfiles();
  assert.equal(p.needsProfileOnboarding(), false);
  await p.selectProfile(null, 'Ana');
  const second = JSON.parse(globalThis.profileStorage).activeId;
  assert.notEqual(first, second);
  p = await launch();
  await p.initializeProfiles();
  assert.equal(p.profileSnapshot().profiles.length, 2);
  await p.selectProfile(first);
  p = await launch();
  await p.initializeProfiles();
  assert.equal(p.profileTelemetry().profile_id, first);
  const before = globalThis.profileStorage;
  globalThis.failWrite = true;
  await assert.rejects(p.selectProfile(null, 'Ben'));
  assert.equal(globalThis.profileStorage, before);
  globalThis.failWrite = false;
  await p.selectProfile(null);
  p = await launch();
  await p.initializeProfiles();
  assert.equal(p.activeProfile(), null);
  assert.equal(p.profileSnapshot().profiles.length, 2);
  globalThis.profileStorage = '{broken';
  p = await launch();
  await assert.rejects(p.initializeProfiles());
  assert.equal(globalThis.profileStorage, '{broken');
  assert.equal(p.profileSnapshot().ready, false);
});

test('first named profile continues in this runtime; later switches still require reload', async () => {
  globalThis.profileStorage = null;
  globalThis.sessionProfile = null;
  globalThis.failWrite = false;
  const p = await launch();
  await p.initializeProfiles();
  await p.selectFirstProfile('Lina');
  const first = p.profileSnapshot().activeId;
  assert.notEqual(first, 'guest');
  assert.equal(p.activeProfile().name, 'Lina');
  assert.equal(p.profileSnapshot().hasChoice, true);
  assert.equal(p.profileSnapshot().choosing, true, 'keep the picker covering profile setup');
  assert.equal(p.needsProfileOnboarding(), true);
  p.completeProfileChoice();
  assert.equal(p.profileSnapshot().choosing, false);
  await assert.rejects(p.selectFirstProfile('Other'));
  await p.finishProfileOnboarding();
  await p.selectProfile(null, 'Other');
  assert.equal(
    p.profileSnapshot().activeId,
    first,
    'existing runtime must not mix student identities'
  );
  const restarted = await launch();
  await restarted.initializeProfiles();
  assert.equal(restarted.activeProfile().name, 'Other');
  assert.equal(restarted.profileSnapshot().profiles.length, 2);
});

test('first Guest needs no reload; failed first writes keep the initial chooser intact', async () => {
  globalThis.profileStorage = null;
  globalThis.sessionProfile = null;
  const p = await launch();
  await p.initializeProfiles();
  globalThis.failWrite = true;
  await assert.rejects(p.selectFirstProfile('Lina'));
  assert.equal(p.profileSnapshot().hasChoice, false);
  assert.equal(p.profileSnapshot().profiles.length, 0);
  assert.equal(globalThis.profileStorage, null);
  globalThis.failWrite = false;
  await p.selectFirstProfile();
  assert.equal(p.profileSnapshot().activeId, 'guest');
  assert.equal(p.profileSnapshot().hasChoice, true);
  assert.equal(p.needsProfileOnboarding(), true);
  await p.finishProfileOnboarding();
  const restarted = await launch();
  await restarted.initializeProfiles();
  assert.equal(restarted.profileSnapshot().choosing, false);
  assert.equal(restarted.needsProfileOnboarding(), false);
});

for (const names of [[], ['Ana'], ['Ana', 'Ben']]) {
  test(`cold start requires an explicit choice with ${names.length} saved profiles, without changing data`, async () => {
    globalThis.failWrite = false;
    globalThis.sessionProfile = null;
    const profiles = names.map((name, i) => ({id: `student_00000000${i}`, name, createdAt: 123}));
    const activeId = profiles.at(-1)?.id ?? 'guest';
    const original = JSON.stringify({version:1, profiles, activeId, onboarding:false});
    globalThis.profileStorage = original;
    const p = await launch();
    await p.initializeProfiles();
    assert.equal(p.profileSnapshot().choosing, true);
    assert.equal(p.profileSnapshot().requiresChoice, true);
    assert.equal(p.profileSnapshot().activeId, activeId);
    p.cancelProfileChoice();
    assert.equal(p.profileSnapshot().choosing, true, 'Cancel cannot skip a cold-start choice');
    assert.throws(() => p.completeProfileChoice(), /confirm/i);
    assert.equal(globalThis.profileStorage, original);
    globalThis.failWrite = true;
    await assert.rejects(p.selectProfile(profiles[0]?.id ?? null));
    assert.equal(globalThis.sessionProfile, null, 'failed saves do not grant a session');
    globalThis.failWrite = false;
    await p.selectProfile(profiles[0]?.id ?? null);
    assert.equal(p.profileSnapshot().activeId, activeId, 'identity cannot change in the old runtime');
    const reloaded = await launch();
    await reloaded.initializeProfiles();
    assert.equal(reloaded.profileSnapshot().choosing, false, 'intentional JS reload continues confirmed session');
    assert.equal(reloaded.needsProfileOnboarding(), false, 'returning students do not repeat onboarding');
    assert.deepEqual(reloaded.profileSnapshot().profiles, profiles);
    await reloaded.beginProfileSession();
    assert.equal(reloaded.profileSnapshot().choosing, false, 'warm foreground retains the session');
    reloaded.requestProfileChoice();
    reloaded.cancelProfileChoice();
    assert.equal(reloaded.profileSnapshot().choosing, false, 'manual switch may still be cancelled');
    globalThis.sessionProfile = null; // Android task finished, even if JS survived.
    await reloaded.beginProfileSession();
    assert.equal(reloaded.profileSnapshot().choosing, true);
    assert.equal(reloaded.profileSnapshot().requiresChoice, true);
    const cold = await launch();
    await cold.initializeProfiles();
    assert.equal(cold.profileSnapshot().choosing, true);
  });
}
