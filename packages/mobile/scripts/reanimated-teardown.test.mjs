import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import test from 'node:test';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
test('Reanimated native state remains valid through concurrent callbacks and teardown', () => {
  const root = process.env.REANIMATED_PATCH_DIR || dirname(require.resolve('react-native-reanimated/package.json'));
  const out = mkdtempSync(join(tmpdir(), 'hiraia-teardown-'));
  try {
    execFileSync('javac', ['-d', out,
      resolve(root, 'android/src/main/java/com/swmansion/reanimated/NativeStateGuard.java'),
      join(here, 'native/NativeStateGuardTest.java')], { stdio: 'inherit' });
    execFileSync('java', ['-cp', out, 'com.swmansion.reanimated.NativeStateGuardTest'], {
      stdio: 'inherit', timeout: 30000,
    });
  } finally { rmSync(out, { recursive: true, force: true }); }
});
