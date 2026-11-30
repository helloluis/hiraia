"""Tala's check-in hooks, end to end in a sandbox: a fixture repository laid out like the real one (host set, mobile
package, docs) carrying the real deploy kit and the frozen gate, a local bare remote standing in for GitHub (through a
URL rewrite in a throwaway Git config), a fake host root, fake pnpm/systemctl/curl/chown/journalctl/node that only
log, fake mobile build scripts, and a local HTTPS server for read-backs (real /usr/bin/curl, a throwaway certificate).
No network, no root, no real build, nothing outside a temporary folder.

    python3 -I -B packages/tala-server/deploy/checkin/test_tala_checkin.py
"""
import argparse
import contextlib
import hashlib
import io
import http.server
import importlib.util
import json
import os
from pathlib import Path
import shutil
import ssl
import subprocess
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch

REPO = Path(__file__).resolve().parents[4]
HOOK = 'packages/tala-server/deploy/checkin/tala_checkin.py'
KIT = ['deploy/checkin_gate.py', 'deploy/checkin-policy.json', 'deploy/test_checkin_gate.py',
       'packages/tala-server/deploy/deploy.sh', HOOK, 'packages/tala-server/deploy/checkin/projection-check.sh']
CANONICAL = 'https://github.com/helloluis/hiraia'
OPENED, RECORDING = [], [False]  # every file this test process opens while RECORDING (Python audit events)


def _audit(event, args):
    if RECORDING[0] and event == 'open' and args and isinstance(args[0], (str, bytes, os.PathLike)):
        OPENED.append(os.fsdecode(args[0]))


sys.addaudithook(_audit)
RECORDS = ['build-manifest.json', 'lock-record.json', 'source-manifest.json']
FRESH = ['fresh-before-projection.json', 'fresh-before-switch.json']

FAKES = {
    'pnpm': r'''echo "pnpm $*" >> "$FAKE_LOG"
case "${1:-}" in
  --version) echo "${FAKE_PNPM_VERSION:-9.15.9}" ;;
  install) mkdir -p node_modules/.pnpm; echo "lockfileVersion: '9.0'" > node_modules/.pnpm/lock.yaml
           echo "layoutVersion: 5" > node_modules/.modules.yaml
           [ -z "${FAKE_LOCK_CHANGE:-}" ] || echo '# changed by the install' >> pnpm-lock.yaml
           [ -z "${FAKE_INSTALL_REMOVE:-}" ] || rm -f "$FAKE_INSTALL_REMOVE"
           [ -z "${FAKE_INSTALL_ADD:-}" ] || echo stray > "$FAKE_INSTALL_ADD"
           [ -z "${FAKE_DURING_INSTALL:-}" ] || bash -c "$FAKE_DURING_INSTALL" >&2 ;;
  build) mkdir -p .next/server .next/cache; id="build-$(date +%s%N)"; echo "$id" > .next/BUILD_ID
         echo "page $id" > .next/server/page.js; echo runtime > .next/cache/fetch
         [ -z "${FAKE_DIRTY_BUILD:-}" ] || echo touched >> package.json
         [ -z "${FAKE_STRAY:-}" ] || echo stray > stray.txt
         [ -z "${FAKE_TAMPER:-}" ] || echo tampered >> "$FAKE_TAMPER"
         [ -z "${FAKE_DURING_BUILD:-}" ] || bash -c "$FAKE_DURING_BUILD" >&2 ;;
esac''',
    'node': 'echo "${FAKE_NODE_VERSION:-v22.23.4}"',
    'systemctl': 'echo "systemctl $*" >> "$FAKE_LOG"',
    'journalctl': 'echo "journalctl $*" >> "$FAKE_LOG"',
    'chown': 'echo "chown $*" >> "$FAKE_LOG"',
    # The server's GET /api/v1/health: {"ok":true,"version":"<SERVER_VERSION>+<TALA_BUILD_ID>",...}
    'curl': r'''echo "curl $*" >> "$FAKE_LOG"
live="$(basename "$(readlink -f "$TALA_ROOT/current")")"
case " ${FAKE_UNHEALTHY:-} " in *" $live "*) exit 7;; esac
build="$(sed -n 's/^TALA_BUILD_ID=//p' "$TALA_ROOT/build.env")"
out=/dev/stdout; while [ $# -gt 0 ]; do [ "$1" = -o ] && out="$2"; shift; done
case " ${FAKE_OLD_LABEL:-} " in *" $live "*) build=tala-v1-demo.0;; esac
case " ${FAKE_NOT_JSON:-} " in *" $live "*) echo '<html>502 Bad Gateway</html>' > "$out"; exit 0;; esac
printf '{"ok":true,"version":"0.1.0+%s","environment":"production"}\n' "$build" > "$out"''',
}

# The real interpreter, then (once the adapter's preflight has passed) an outside change: the window between preflight
# and projection, with the real gate and a real bare remote (nothing about verification is replaced).
PYTHON_AFTER_PREFLIGHT = r'''#!/bin/bash
/usr/bin/python3 "$@"; rc=$?
for arg in "$@"; do
  if [ "$arg" = preflight ] && [ "$rc" = 0 ] && [ -n "${FAKE_AFTER_PREFLIGHT:-}" ]; then bash -c "$FAKE_AFTER_PREFLIGHT" >&2; fi
done
exit $rc
'''

# Fixture stand-ins for the SDK's apksigner and aapt2: the expected (demo.1) APK reports demo.1's signer and identity,
# any other APK the candidate's (FAKE_* overrides for the negative cases).
APKSIGNER = r'''#!/bin/bash
apk="${@: -1}"; digest="$FAKE_DEMO1_CERT"
[ "$apk" = "$FAKE_EXPECTED_APK" ] || digest="${FAKE_CANDIDATE_CERT:-$FAKE_DEMO1_CERT}"
echo "Signer #1 certificate DN: CN=Tala Next Demo"
echo "Signer #1 certificate SHA-256 digest: $digest"
echo "Signer #1 certificate SHA-1 digest: 0000000000000000000000000000000000000000"
'''
AAPT2 = r'''#!/bin/bash
apk="${@: -1}"
if [ "$apk" = "$FAKE_EXPECTED_APK" ]; then
  echo "package: name='com.hiraia.tala.next' versionCode='1' versionName='1.0.0-demo.1' platformBuildVersionName='16'"
else
  echo "package: name='${FAKE_PACKAGE:-com.hiraia.tala.next}' versionCode='${FAKE_VERSION_CODE:-4}' versionName='${FAKE_VERSION_NAME:-1.0.0-demo.4}' platformBuildVersionName='16'"
fi
'''

MOBILE_BUILD = r'''#!/usr/bin/env bash
# Fixture stand-in for the package's build script: writes an APK and its manifest the way the real one does.
set -euo pipefail
variant="$1"; package="$(cd "$(dirname "$0")/.." && pwd)"
echo "$(basename "$0") TALA_QVAC=${TALA_QVAC:-unset} in $(cd "$package/../.." && pwd)" >> "$FAKE_LOG"
[ -z "${FAKE_MOBILE_FAIL:-}" ] || exit 3
[ -z "${FAKE_DURING_BUILD:-}" ] || bash -c "$FAKE_DURING_BUILD" >&2
[ -z "${FAKE_BUILD_TOUCH_SOURCE:-}" ] || echo touched >> "$package/package.json"
# the recipe's generated outputs, one file in each root
for out in dist/_expo/static/js/android/index.hbc modules/tala-offline/android/src/main/assets/tala-offline/app.js \
           .expo/settings.json android/app/build/outputs/apk/release/app-release.apk android/.gradle/8.14/cache.bin \
           modules/tala-offline/android/build/tmp/compile.bin node_modules/.cache/metro/entry; do
  mkdir -p "$(dirname "$package/$out")"; echo "generated $out" > "$package/$out"
done
mkdir -p "$FAKE_APK_OUT"; touch "$FAKE_APK_OUT/.script-ran"; apk="$FAKE_APK_OUT/$variant.apk"
head -c 4096 /dev/urandom > "$apk"; printf '%s' "${FAKE_APK_VERSION:-1.0.0-demo.4}" >> "$apk"
sha="$(sha256sum "$apk" | cut -d' ' -f1)"; [ -z "${FAKE_BAD_MANIFEST:-}" ] || sha=0000
printf '{"file":"/download/%s.apk","version":"%s","versionCode":4,"buildDate":"2026-11-29T00:00:00Z","sha256":"%s","bytes":%s,"minAndroid":"7.0 (API 24)","applicationId":"com.hiraia.tala.next"}\n' \
  "$variant" "${FAKE_APK_VERSION:-1.0.0-demo.4}" "$sha" "$(stat -c %s "$apk")" > "$FAKE_APK_OUT/$variant-apk.json"
'''


class Sandbox:
    def __init__(self, tmp):
        t = self.t = Path(tmp).resolve()
        self.upstream, self.remote, self.checkout = t / 'upstream', t / 'remote.git', t / 'checkout'
        self.root, self.evidence, self.reviews = t / 'opt/tala', t / 'evidence/receipts', t / 'evidence/reviews'
        self.bin, self.log = t / 'bin', t / 'calls.log'
        for folder in (self.upstream, self.root / 'releases', self.reviews, self.bin, t / 'home'):
            folder.mkdir(parents=True)
        (t / 'gitconfig').write_text(f'[user]\n\tname = Fixture\n\temail = fixture@example.invalid\n'
                                     f'[url "{self.remote}"]\n\tinsteadOf = {CANONICAL}\n'
                                     '[advice]\n\tdetachedHead = false\n[init]\n\tdefaultBranch = main\n')
        for name, body in FAKES.items():
            (self.bin / name).write_text('#!/bin/bash\n' + body + '\n')
            (self.bin / name).chmod(0o755)
        self.base_env = {'PATH': f'{self.bin}:/usr/local/bin:/usr/bin:/bin', 'HOME': str(t / 'home'),
                         'LANG': 'C.UTF-8', 'GIT_CONFIG_GLOBAL': str(t / 'gitconfig'), 'GIT_CONFIG_NOSYSTEM': '1',
                         'TALA_ROOT': str(self.root), 'TALA_RELEASE_EVIDENCE': str(self.evidence),
                         'TALA_HEALTH_TRIES': '2', 'FAKE_LOG': str(self.log), 'FAKE_APK_OUT': str(t / 'apk-out')}
        # History: base -> tala-v1-demo.1 (the kit, laid out like the repository) -> tala-v1-demo.2 (a web change).
        self.git(self.upstream, 'init', '-q')
        self.write('README.txt', 'fixture\n')
        self.base = self.commit('base')
        for rel in KIT:
            (self.upstream / rel).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(REPO / rel, self.upstream / rel)
        self.write('.gitignore', 'node_modules/\n__pycache__/\n')
        self.write('package.json', '{"name": "fixture-root", "private": true}\n')
        self.write('pnpm-lock.yaml', "lockfileVersion: '9.0'\n")
        self.write('patches/fixture.patch', 'patch\n')
        self.write('scripts/fix-qvac-win32.mjs', '// host set\n')
        self.write('scripts/other.mjs', '// not in the host set\n')
        self.write('packages/tala-core/index.ts', 'export {};\n')
        self.write('packages/tala-server/src/modules/core/version.ts', "export const SERVER_VERSION = '0.1.0';\n")
        self.write('packages/tala-web/.gitignore', '.next/\n')
        self.write('packages/tala-web/package.json', '{"name": "@hiraia/tala-web"}\n')
        os.symlink('package.json', self.upstream / 'packages/tala-web/package-link.json')
        self.write('packages/brand/logo.svg', '<svg/>\n')
        for script in ('build-demo.sh', 'build-variant.sh'):
            self.write(f'packages/tala-mobile/scripts/{script}', MOBILE_BUILD.replace(
                'variant="$1"', 'variant=tala' if script == 'build-demo.sh' else
                'variant=tala-$([ "${TALA_QVAC:-0}" = 1 ] && echo with-qvac || echo standard-check)'), mode=0o755)
        self.write('docs/notes.txt', 'notes\n')
        # The Android build projection's inputs (and neighbours it must leave out).
        self.write('tsconfig.base.json', '{"compilerOptions": {"target": "ES2022"}}\n')
        self.write('packages/tala-mobile/package.json', '{"name": "@hiraia/tala-mobile"}\n')
        self.write('packages/tala-mobile/modules/tala-offline/package.json', '{"name": "tala-offline"}\n')
        self.write('packages/tala-mobile/build-workspace/package.json', '{"name": "tala-android-build-workspace"}\n')
        self.write('packages/tala-mobile/build-workspace/pnpm-workspace.yaml', "packages:\n  - 'packages/tala-mobile'\n")
        self.write('packages/tala-mobile/build-workspace/pnpm-lock.yaml', "lockfileVersion: '9.0'\n# fixture mini lock\n")
        self.write('packages/tala-mobile/build-workspace/.npmrc', 'shamefully-hoist=true\n')
        self.write('packages/tala-desktop/scripts/build-offline.cjs', '// fixture reader builder\n')
        self.write('packages/tala-desktop/scripts/checkin.cjs', '// fixture fixturePaths\n')
        self.write('packages/tala-desktop/scripts/other.cjs', '// not needed by the reader build\n')
        self.write('packages/tala-desktop/src/main.cjs', '// desktop app, not projected\n')
        self.demo1 = self.commit('tala-v1-demo.1', tag='tala-v1-demo.1')
        self.write('packages/tala-web/package.json', '{"name": "@hiraia/tala-web", "version": "2"}\n')
        self.demo2 = self.commit('tala-v1-demo.2', tag='tala-v1-demo.2')
        self.git(t, 'init', '-q', '--bare', str(self.remote))
        self.push()
        self.git(t, 'clone', '-q', CANONICAL, str(self.checkout))

    def write(self, rel, text, mode=0o644):
        path = self.upstream / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)
        path.chmod(mode)

    def git(self, cwd, *args, env=None):
        return subprocess.run(['git', '-C', str(cwd), *args], env=env or self.base_env, check=True,
                              capture_output=True, text=True).stdout.strip()

    def commit(self, message, tag=None):
        self.git(self.upstream, 'add', '-A')
        self.git(self.upstream, 'commit', '-q', '-m', message)
        if tag:
            self.git(self.upstream, 'tag', '-a', tag, '-m', tag)
        return self.git(self.upstream, 'rev-parse', 'HEAD')

    def push(self, *refs):
        self.git(self.upstream, 'push', '-q', '--force', CANONICAL, *(refs or ('main', '--tags')))

    def at(self, tag):
        self.git(self.checkout, 'fetch', '-q', '--force', 'origin', f'refs/tags/{tag}:refs/tags/{tag}')
        self.git(self.checkout, 'checkout', '-q', '--detach', f'refs/tags/{tag}')

    def py(self, script, *args, env=None, check=False):
        return subprocess.run(['python3', '-I', '-B', str(script), *args], env=env or self.base_env, check=check,
                              capture_output=True, text=True, timeout=300)

    def hook(self, *args, env):
        return self.py(self.checkout / HOOK, *args, env=env)

    def review(self, tag, base):
        """The owner's review of the checkout at the tag, kept outside every checkout."""
        self.at(tag)
        out = self.reviews / f'{tag}.json'
        self.py(self.checkout / 'deploy/checkin_gate.py', '--root', str(self.checkout), 'review', '--base', base,
                '--reviewer', 'Fixture owner', '--test', 'python3 -I -B -c pass', '--output', str(out),
                '--rights-reviewed', '--triggers-reviewed', check=True)
        return out

    def env(self, ref=None, review=None, **extra):
        env = dict(self.base_env)
        if ref:
            env['HIRAIA_RELEASE_REF'] = ref if ref.startswith('refs/') else f'refs/tags/{ref}'
        if review:
            env['HIRAIA_CHECKIN_REVIEW'] = str(review)
        env.update({k: str(v) for k, v in extra.items()})
        return env

    def deploy(self, *args, env, script=None):
        return subprocess.run(['bash', str(script or self.checkout / 'packages/tala-server/deploy/deploy.sh'), *args],
                              env=env, capture_output=True, text=True, timeout=300)

    def deploy_tag(self, tag, base, **extra):
        review = self.review(tag, base)
        return self.deploy(tag, env=self.env(tag, review, **extra)), review

    def live(self):
        current = self.root / 'current'
        return Path(os.readlink(current)).name if current.is_symlink() else None

    def calls(self):
        return self.log.read_text().splitlines() if self.log.exists() else []

    def records(self, tag, name, rollback=False):
        return [p for p in sorted((self.evidence / tag).glob(f'*/{name}'))
                if p.parent.name.endswith('-rollback') == rollback]

    def record(self, tag, name, rollback=False):
        found = self.records(tag, name, rollback)
        assert len(found) == 1, found
        return json.loads(found[0].read_text())

    def git_tree_of_host_set(self, commit):
        """The projection's tree as Git itself computes it: an index holding only the host-set files."""
        index = self.t / f'index-{commit[:8]}'
        env = dict(self.base_env, GIT_INDEX_FILE=str(index))
        listing = self.git(self.upstream, 'ls-tree', '-r', '--full-tree', commit)
        keep = [row for row in listing.splitlines() if
                '/' not in row.split('\t', 1)[1] or row.split('\t', 1)[1] == 'scripts/fix-qvac-win32.mjs' or
                row.split('\t', 1)[1].startswith(('patches/', 'packages/tala-core/', 'packages/tala-server/',
                                                  'packages/tala-web/', 'packages/brand/'))]
        subprocess.run(['git', '-C', str(self.upstream), 'update-index', '--index-info'],
                       input='\n'.join(f"{r.split()[0]} {r.split()[2]}\t{r.split(chr(9), 1)[1]}" for r in keep) + '\n',
                       env=env, check=True, capture_output=True, text=True)
        return self.git(self.upstream, 'write-tree', env=env)


class WebDeploy(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.s = Sandbox(tmp.name)

    def first_release(self):
        r, _ = self.s.deploy_tag('tala-v1-demo.1', self.s.base)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.s.log.write_text('')  # only what follows counts

    def assert_nothing_staged(self, r, *, says, release='tala-v1-demo.2'):
        self.assertNotEqual(r.returncode, 0)
        self.assertIn(says, r.stderr)
        self.assertFalse((self.s.root / 'releases' / release).exists(), 'no release staged')
        self.assertEqual(self.s.calls(), [], 'no install, build, chown, restart or health call')
        self.assertEqual(self.s.live(), 'tala-v1-demo.1', 'current unchanged')
        self.assertEqual((self.s.root / 'build.env').read_text(), 'TALA_BUILD_ID=tala-v1-demo.1\n')

    def test_deploys_an_exact_projection_of_the_reviewed_tag(self):
        self.first_release()
        r, _ = self.s.deploy_tag('tala-v1-demo.2', self.s.demo1)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(self.s.live(), 'tala-v1-demo.2')
        rel = self.s.root / 'releases/tala-v1-demo.2'
        for absent in ('packages/tala-mobile', 'docs', 'deploy', 'scripts/other.mjs', '.git'):
            self.assertFalse((rel / absent).exists(), f'{absent} is not in the host set')
        self.assertEqual(os.readlink(rel / 'packages/tala-web/package-link.json'), 'package.json')
        self.assertTrue(os.access(rel / 'packages/tala-server/deploy/deploy.sh', os.X_OK))
        receipt = self.s.record('tala-v1-demo.2', 'receipt.json')
        self.assertEqual((receipt['commit'], receipt['remote']['ref']), (self.s.demo2, 'refs/tags/tala-v1-demo.2'))
        self.assertEqual(sorted(x['name'] for x in receipt['artifacts']), sorted(RECORDS + FRESH))
        for name in FRESH:
            self.assertEqual(self.s.record('tala-v1-demo.2', name)['remote']['commit'], self.s.demo2)
        self.assertIn('version 0.1.0+tala-v1-demo.2', receipt['verification'])
        source = self.s.record('tala-v1-demo.2', 'source-manifest.json')
        self.assertEqual(source['tree'], self.s.git_tree_of_host_set(self.s.demo2), 'tree id as Git computes it')
        self.assertEqual([c.split()[:2] for c in self.s.calls()][:4],
                         [['pnpm', 'install'], ['pnpm', 'build'], ['chown', '-R'], ['systemctl', 'restart']])

    def test_refuses_without_a_review(self):
        self.first_release()
        self.s.at('tala-v1-demo.2')
        self.assert_nothing_staged(self.s.deploy('tala-v1-demo.2', env=self.s.env('tala-v1-demo.2')),
                                   says='HIRAIA_CHECKIN_REVIEW')

    def test_refuses_a_ref_other_than_the_tag(self):
        self.first_release()
        review = self.s.review('tala-v1-demo.2', self.s.demo1)
        r = self.s.deploy('tala-v1-demo.2', env=self.s.env('refs/heads/main', review))
        self.assert_nothing_staged(r, says='HIRAIA_RELEASE_REF must be exactly refs/tags/tala-v1-demo.2')

    def test_refuses_the_review_of_other_source(self):
        self.first_release()
        self.s.at('tala-v1-demo.2')
        r = self.s.deploy('tala-v1-demo.2', env=self.s.env('tala-v1-demo.2', self.s.reviews / 'tala-v1-demo.1.json'))
        self.assert_nothing_staged(r, says='different source')

    def test_refuses_a_checkout_not_at_the_tag(self):
        self.first_release()
        review = self.s.review('tala-v1-demo.2', self.s.demo1)
        self.s.at('tala-v1-demo.1')
        self.assert_nothing_staged(self.s.deploy('tala-v1-demo.2', env=self.s.env('tala-v1-demo.2', review)),
                                   says='not at tala-v1-demo.2')

    def test_refuses_dirty_trees(self):
        self.first_release()
        review = self.s.review('tala-v1-demo.2', self.s.demo1)
        for change in ('README.txt', 'stray.py'):
            with self.subTest(change):
                (self.s.checkout / change).write_text('edited on the host\n')
                r = self.s.deploy('tala-v1-demo.2', env=self.s.env('tala-v1-demo.2', review))
                self.assert_nothing_staged(r, says='Dirty')
                self.s.git(self.s.checkout, 'checkout', '-q', '--', '.')
                (self.s.checkout / 'stray.py').unlink(missing_ok=True)

    def test_refuses_a_sparse_checkout(self):
        self.first_release()
        review = self.s.review('tala-v1-demo.2', self.s.demo1)
        self.s.git(self.s.checkout, 'sparse-checkout', 'set', '--no-cone', '/*', '!/docs/')
        self.assert_nothing_staged(self.s.deploy('tala-v1-demo.2', env=self.s.env('tala-v1-demo.2', review)),
                                   says='skip-worktree')

    def test_refuses_when_the_remote_tag_moved(self):
        self.first_release()
        review = self.s.review('tala-v1-demo.2', self.s.demo1)
        self.s.push(f'{self.s.demo1}:refs/tags/tala-v1-demo.2')
        self.assert_nothing_staged(self.s.deploy('tala-v1-demo.2', env=self.s.env('tala-v1-demo.2', review)),
                                   says='mismatch')

    def test_refuses_a_review_kept_inside_the_checkout(self):
        self.first_release()
        review = self.s.review('tala-v1-demo.2', self.s.demo1)
        inside = self.s.checkout / '.git' / 'review.json'
        shutil.copy(review, inside)
        self.assert_nothing_staged(self.s.deploy('tala-v1-demo.2', env=self.s.env('tala-v1-demo.2', inside)),
                                   says='outside the source checkout')

    def test_refuses_a_copied_script(self):
        self.first_release()
        review = self.s.review('tala-v1-demo.2', self.s.demo1)
        copy = self.s.t / 'copied'
        (copy / 'checkin').mkdir(parents=True)
        shutil.copy2(self.s.checkout / 'packages/tala-server/deploy/deploy.sh', copy / 'deploy.sh')
        shutil.copy2(self.s.checkout / HOOK, copy / 'checkin/tala_checkin.py')
        r = self.s.deploy('tala-v1-demo.2', env=self.s.env('tala-v1-demo.2', review), script=copy / 'deploy.sh')
        self.assert_nothing_staged(r, says='not a copy')
        self.assertIn('not a copy', self.s.py(copy / 'checkin/tala_checkin.py', 'finish', '--run', 'x').stderr)

    def test_refuses_a_gate_other_than_the_frozen_one(self):
        self.first_release()
        gate = self.s.upstream / 'deploy/checkin_gate.py'
        gate.write_text(gate.read_text() + '# changed\n')
        self.s.commit('changed gate', tag='tala-v1-demo.3')
        self.s.push()
        r, _ = self.s.deploy_tag('tala-v1-demo.3', self.s.demo1)
        self.assert_nothing_staged(r, says='not the frozen shared gate', release='tala-v1-demo.3')

    def test_never_rebuilds_a_live_or_retained_release(self):
        self.first_release()
        r = self.s.deploy('tala-v1-demo.1', env=self.s.env('tala-v1-demo.1', self.s.reviews / 'tala-v1-demo.1.json'))
        self.assertIn('already live', r.stderr)
        (self.s.root / 'releases/tala-v1-demo.2').mkdir()
        r, _ = self.s.deploy_tag('tala-v1-demo.2', self.s.demo1)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn('never rebuilt in place', r.stderr)
        self.assertEqual(self.s.calls(), [])

    def test_a_build_that_changes_or_adds_source_is_never_switched_to(self):
        for fault, says in (('FAKE_DIRTY_BUILD', 'differs from the commit'), ('FAKE_STRAY', 'outside the commit')):
            with self.subTest(fault):
                self.setUp()
                self.first_release()
                r, _ = self.s.deploy_tag('tala-v1-demo.2', self.s.demo1, **{fault: 1})
                self.assertNotEqual(r.returncode, 0)
                self.assertIn(says, r.stderr)
                self.assertEqual(self.s.live(), 'tala-v1-demo.1')
                self.assertIn('pnpm build', self.s.calls())
                self.assertNotIn('systemctl restart tala', self.s.calls())

    def test_unhealthy_wrong_label_or_not_json_puts_back_exactly_the_previous_release(self):
        for fault in ('FAKE_UNHEALTHY', 'FAKE_OLD_LABEL', 'FAKE_NOT_JSON'):
            with self.subTest(fault):
                self.setUp()
                self.first_release()
                r, _ = self.s.deploy_tag('tala-v1-demo.2', self.s.demo1, **{fault: 'tala-v1-demo.2'})
                self.assertEqual(r.returncode, 1, r.stderr)
                self.assertEqual(self.s.live(), 'tala-v1-demo.1')
                self.assertEqual((self.s.root / 'build.env').read_text(), 'TALA_BUILD_ID=tala-v1-demo.1\n')
                self.assertEqual(len([c for c in self.s.calls() if c.startswith('curl')]), 2 + 1, 'bounded tries')
                recovery = self.s.record('tala-v1-demo.2', 'recovery.json')
                self.assertTrue(recovery['healthy'])
                self.assertEqual(Path(recovery['restored']['path']).name, 'tala-v1-demo.1')
                self.assertEqual(self.s.records('tala-v1-demo.2', 'receipt.json'), [], 'no receipt when abandoned')

    def assert_old_runtime_stays_live(self, r, *, says, projected):
        self.assertNotEqual(r.returncode, 0)
        self.assertIn(says, r.stderr)
        self.assertNotIn('systemctl restart tala', self.s.calls(), 'no restart')
        self.assertFalse([c for c in self.s.calls() if c.startswith('curl')], 'never switched, so never health-checked')
        self.assertEqual(self.s.live(), 'tala-v1-demo.1', 'no symlink switch: the old runtime stays live')
        self.assertEqual((self.s.root / 'build.env').read_text(), 'TALA_BUILD_ID=tala-v1-demo.1\n')
        self.assertEqual((self.s.root / 'releases/tala-v1-demo.2').exists(), projected)
        self.assertEqual(self.s.records('tala-v1-demo.2', 'receipt.json'), [])

    def move_remote_tag(self):
        return f"git -C {self.s.upstream} push -q --force {CANONICAL} {self.s.demo1}:refs/tags/tala-v1-demo.2"

    def dirty_checkout(self):
        return f"echo 'edited on the host' >> {self.s.checkout}/README.txt"

    def test_remote_tag_moved_during_the_build_never_switches(self):
        self.first_release()
        r, _ = self.s.deploy_tag('tala-v1-demo.2', self.s.demo1, FAKE_DURING_BUILD=self.move_remote_tag())
        self.assert_old_runtime_stays_live(r, says='mismatch', projected=True)
        self.assertIn('pnpm build', self.s.calls())
        self.assertEqual(self.s.records('tala-v1-demo.2', FRESH[1]), [], 'the failed fresh check recorded nothing')
        self.assertEqual(self.s.records('tala-v1-demo.2', 'build-manifest.json'), [])

    def test_checkout_dirtied_during_the_build_never_switches(self):
        self.first_release()
        r, _ = self.s.deploy_tag('tala-v1-demo.2', self.s.demo1, FAKE_DURING_BUILD=self.dirty_checkout())
        self.assert_old_runtime_stays_live(r, says='Dirty', projected=True)
        self.assertEqual(self.s.records('tala-v1-demo.2', 'build-manifest.json'), [])

    def deploy_with_change_after_preflight(self, change):
        shim = self.s.t / 'shim'
        shim.mkdir(exist_ok=True)
        (shim / 'python3').write_text(PYTHON_AFTER_PREFLIGHT)
        (shim / 'python3').chmod(0o755)
        review = self.s.review('tala-v1-demo.2', self.s.demo1)
        env = self.s.env('tala-v1-demo.2', review, FAKE_AFTER_PREFLIGHT=change)
        env['PATH'] = f"{shim}:{env['PATH']}"
        return self.s.deploy('tala-v1-demo.2', env=env)

    def test_remote_tag_moved_before_the_projection_stages_nothing(self):
        self.first_release()
        r = self.deploy_with_change_after_preflight(self.move_remote_tag())
        self.assert_old_runtime_stays_live(r, says='mismatch', projected=False)
        self.assertEqual(self.s.calls(), [], 'no install, build or restart')
        self.assertEqual(len(self.s.records('tala-v1-demo.2', 'preflight.json')), 1, 'preflight had passed')
        self.assertEqual(self.s.records('tala-v1-demo.2', FRESH[0]), [])

    def test_checkout_dirtied_before_the_projection_stages_nothing(self):
        self.first_release()
        r = self.deploy_with_change_after_preflight(self.dirty_checkout())
        self.assert_old_runtime_stays_live(r, says='Dirty', projected=False)
        self.assertEqual(self.s.calls(), [], 'no install, build or restart')
        self.assertEqual(len(self.s.records('tala-v1-demo.2', 'preflight.json')), 1, 'preflight had passed')

    def test_a_failed_first_deploy_has_nothing_to_put_back(self):
        r, _ = self.s.deploy_tag('tala-v1-demo.1', self.s.base, FAKE_UNHEALTHY='tala-v1-demo.1')
        self.assertEqual(r.returncode, 1)
        self.assertEqual(os.readlink(self.s.root / 'current'), str(self.s.root / 'releases/tala-v1-demo.1'))
        self.assertEqual(self.s.records('tala-v1-demo.1', 'recovery.json'), [])

    def test_a_previous_release_that_changed_is_not_put_back(self):
        self.first_release()
        page = self.s.root / 'releases/tala-v1-demo.1/packages/tala-web/.next/server/page.js'
        r, _ = self.s.deploy_tag('tala-v1-demo.2', self.s.demo1, FAKE_UNHEALTHY='tala-v1-demo.2', FAKE_TAMPER=page)
        self.assertEqual(r.returncode, 1)
        self.assertIn('changed since preflight', r.stderr)
        self.assertEqual(self.s.live(), 'tala-v1-demo.2', 'left for a human, not swapped for changed bytes')
        self.assertEqual(self.s.records('tala-v1-demo.2', 'recovery.json'), [])

    def test_rollback_needs_its_own_receipt_and_unchanged_bytes(self):
        self.first_release()
        receipt1 = self.s.records('tala-v1-demo.1', 'receipt.json')[0]
        r, review2 = self.s.deploy_tag('tala-v1-demo.2', self.s.demo1)
        self.assertEqual(r.returncode, 0, r.stderr)
        receipt2 = self.s.records('tala-v1-demo.2', 'receipt.json')[0]
        env = self.s.env('tala-v1-demo.2', review2)  # the tooling checkout is at tala-v1-demo.2
        self.s.log.write_text('')
        self.assertEqual(self.s.deploy('--rollback', 'tala-v1-demo.1', env=env).returncode, 2, 'a receipt is required')
        r = self.s.deploy('--rollback', 'tala-v1-demo.1', '--recovery-receipt', str(receipt2), env=env)
        self.assertIn('not the validated deploy of this retained release', r.stderr)
        rel1 = self.s.root / 'releases/tala-v1-demo.1'
        for target, says in ((rel1 / 'packages/tala-web/.next/server/page.js', 'web build is not byte-identical'),
                             (rel1 / 'packages/tala-core/index.ts', 'differs from the commit'),
                             (rel1 / 'node_modules/.modules.yaml', 'lock integrity')):
            original = target.read_bytes()
            target.write_bytes(original + b'changed')
            r = self.s.deploy('--rollback', 'tala-v1-demo.1', '--recovery-receipt', str(receipt1), env=env)
            self.assertEqual(r.returncode, 1)
            self.assertIn(says, r.stderr)
            target.write_bytes(original)
        self.assertEqual((self.s.calls(), self.s.live()), ([], 'tala-v1-demo.2'), 'refusals switch nothing')
        r = self.s.deploy('--rollback', 'tala-v1-demo.1', '--recovery-receipt', str(receipt1), env=env)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(self.s.live(), 'tala-v1-demo.1')
        self.assertFalse([c for c in self.s.calls() if c.startswith('pnpm')], 'a rollback never builds')
        done = self.s.record('tala-v1-demo.1', 'receipt.json', rollback=True)
        self.assertTrue(done['operation'].startswith('tala-web-rollback tag=tala-v1-demo.1 '))
        self.assertIn('version 0.1.0+tala-v1-demo.1', done['verification'])
        self.assertEqual(done['preflight']['tala']['recoveryReceipt']['sha256'],
                         hashlib.sha256(receipt1.read_bytes()).hexdigest())


class ProjectionContract(unittest.TestCase):
    """projection-check.sh, the contract a full clone elsewhere (b11-002) runs; here with fake node and pnpm."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.s = Sandbox(tmp.name)
        self.s.at('tala-v1-demo.2')
        self.script = self.s.checkout / 'packages/tala-server/deploy/checkin/projection-check.sh'

    def run_contract(self, out, **extra):
        return subprocess.run(['bash', str(self.script), 'tala-v1-demo.2', str(out)], env=self.s.env(**extra),
                              capture_output=True, text=True, timeout=300)

    def test_passes_and_reports_the_projection(self):
        out = self.s.t / 'contract'
        r = self.run_contract(out)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        summary = (out / 'summary.txt').read_text()
        self.assertIn(f'projection tree {self.s.git_tree_of_host_set(self.s.demo2)}', summary)
        self.assertIn('still byte-identical', summary)
        self.assertIn('PASSED', summary)
        self.assertEqual([c for c in self.s.calls() if c.startswith('pnpm i')],
                         ['pnpm install --frozen-lockfile --filter @hiraia/tala-web...'])

    def test_refuses_other_tool_versions_and_a_build_that_writes_outside(self):
        r = self.run_contract(self.s.t / 'a', FAKE_PNPM_VERSION='9.15.4')
        self.assertEqual(r.returncode, 1)
        self.assertIn('pnpm is 9.15.4, not 9.15.9', r.stdout)
        self.assertFalse((self.s.t / 'a/projection').exists(), 'stops before exporting')
        r = self.run_contract(self.s.t / 'b', FAKE_NODE_VERSION='v24.21.0')
        self.assertIn('node is v24.21.0, not v22.23.4', r.stdout)
        r = self.run_contract(self.s.t / 'c', FAKE_STRAY=1)
        self.assertEqual(r.returncode, 1)
        self.assertIn('outside the commit', r.stdout)


class Https:
    """A local HTTPS server standing in for https://tala.hiraia.org/download (self-signed for localhost). `stable`
    serves requests without a query (the stable alias), `busted` those with one (a cache-bust)."""

    def __init__(self, tmp, served):
        self.cert, key, self.stable, self.busted = tmp / 'cert.pem', tmp / 'key.pem', served, served
        subprocess.run(['openssl', 'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes',
                        '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost',
                        '-keyout', str(key), '-out', str(self.cert)], check=True, capture_output=True)
        outer = self

        class Handler(http.server.SimpleHTTPRequestHandler):
            def translate_path(self, path):
                folder = outer.busted if '?' in path else outer.stable
                return str(folder / path.split('?', 1)[0].rsplit('/', 1)[-1])

            def log_message(self, *args):
                pass

        self.httpd = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(self.cert, key)
        self.httpd.socket = context.wrap_socket(self.httpd.socket, server_side=True)
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()
        self.base = f'https://localhost:{self.httpd.server_port}/download'

    def close(self):
        self.httpd.shutdown()
        self.httpd.server_close()


class Android(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.s = Sandbox(tmp.name)
        self.review = self.s.review('tala-v1-demo.2', self.s.demo1)  # the checkout is at tala-v1-demo.2
        self.dest = self.s.t / 'www/download'
        self.dest.mkdir(parents=True)
        self.https = Https(self.s.t, self.dest)
        self.addCleanup(self.https.close)
        self.env = self.s.env('tala-v1-demo.2', self.review, CURL_CA_BUNDLE=self.https.cert)
        self.builds = 0
        # Stand-ins for the retained demo signing files (never opened) and a build-env.sh that changes no tool.
        self.keys = Path(self.env['HOME']) / '.config/hiraia'
        self.keys.mkdir(parents=True)
        for name in ('tala-next-demo.keystore', 'tala-next-demo-signing.env'):
            (self.keys / name).write_text('stand-in, never to be read\n')
            (self.keys / name).chmod(0o600)
        self.sdk = self.s.t / 'android-sdk'
        (self.sdk / 'build-tools/36.0.0').mkdir(parents=True)
        for name, body in (('apksigner', APKSIGNER), ('aapt2', AAPT2)):
            (self.sdk / 'build-tools/36.0.0' / name).write_text(body)
            (self.sdk / 'build-tools/36.0.0' / name).chmod(0o755)
        self.build_env = f'export ANDROID_HOME={self.sdk}\n'
        (self.keys / 'build-env.sh').write_text(self.build_env)
        self.demo1 = self.s.t / 'android-archive/files/tala.apk'  # stands in for the published demo.1 tala.apk
        self.demo1.parent.mkdir(parents=True)
        self.demo1.write_bytes(os.urandom(2048) + b'demo.1')
        self.env.update(FAKE_EXPECTED_APK=str(self.demo1), FAKE_DEMO1_CERT='ab' * 32)

    def adapter(self):
        """The adapter loaded from the fixture checkout, for in-process runs."""
        spec = importlib.util.spec_from_file_location('tala_checkin_fixture', self.s.checkout / HOOK)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        return mod, mod.load_gate(self.s.checkout)

    def build(self, variant='demo', version='1.0.0-demo.4', ref='tala-v1-demo.2', out=None, fixed=None,
              projection=None, expected_signer=None, **extra):
        """build-apk around the (fixture) package build script, in process. FIXTURE-ONLY SUBSTITUTIONS, explicit:
        APK_OUT (the scripts' fixed /tmp/tala-apk) is patched to a temporary folder, so no test touches the real one,
        ANDROID_LOCK_SHA256 to the fixture's mini lock (the real pin is the reviewed b7146d28...), and EXPECTED_SIGNER to
        the fixture's stand-in demo.1 APK (the real pin is e57b860b..., 22,785,838 bytes)."""
        self.builds += 1
        fixed = fixed or self.s.t / f'apk-{self.builds}'
        self.projection = projection or self.s.t / f'projection-{self.builds}'
        env = dict(self.env, FAKE_APK_OUT=str(fixed), FAKE_APK_VERSION=version, **{k: str(v) for k, v in extra.items()})
        env['HIRAIA_RELEASE_REF'] = self.s.env(ref)['HIRAIA_RELEASE_REF']
        mod, gate = self.adapter()
        a = argparse.Namespace(variant=variant, out=str(out or fixed), evidence=str(self.s.evidence),
                               projection=str(self.projection), root=self.s.checkout, run_dir=None,
                               expected_signer_apk=str(expected_signer or self.demo1))
        demo1 = {'bytes': self.demo1.stat().st_size, 'sha256': hashlib.sha256(self.demo1.read_bytes()).hexdigest()}
        self.run_dir = None
        error = None
        lock = hashlib.sha256((self.s.upstream / 'packages/tala-mobile/build-workspace/pnpm-lock.yaml').read_bytes())
        with patch.dict(os.environ, env, clear=True), patch.object(mod, 'APK_OUT', fixed), \
                patch.object(mod, 'ANDROID_LOCK_SHA256', lock.hexdigest()), patch.object(mod, 'EXPECTED_SIGNER', demo1), \
                contextlib.redirect_stdout(io.StringIO()):
            try:
                mod.build_apk(gate, self.s.checkout, a)
            except Exception as caught:  # Refused, or the gate's own refusal
                error = caught
        self.run_dir = a.run_dir
        name = {'demo': 'tala', 'with-qvac': 'tala-with-qvac', 'standard-check': 'tala-standard-check'}[variant]
        result = argparse.Namespace(returncode=1 if error else 0, stderr=str(error or ''))
        built = a.run_dir / 'build-receipt.json' if a.run_dir else Path('/nonexistent')
        return result, fixed / f'{name}.apk', fixed / f'{name}-apk.json', built

    def places(self, expected):
        return ('--dest', str(self.dest), '--retained', str(self.s.t / 'evidence/apk'), '--evidence',
                str(self.s.evidence), '--base-url', self.https.base, '--expected-live-sha256', expected)

    def publish(self, apk, manifest, built, expected='absent', env=None):
        return self.s.hook('publish-apk', '--apk', str(apk), '--manifest', str(manifest), '--build-receipt', str(built),
                           *self.places(expected), env=env or self.env)

    def rollback(self, receipt, expected):
        return self.s.hook('rollback-apk', '--recovery-receipt', str(receipt), *self.places(expected), env=self.env)

    def latest(self, kind, name='receipt.json'):
        return sorted((self.s.evidence / 'android').glob(f'*-{kind}/{name}'))[-1]

    def live(self):
        return [(self.dest / n).read_bytes() for n in ('tala.apk', 'tala-apk.json')]

    @staticmethod
    def sha(path):
        return hashlib.sha256(Path(path).read_bytes()).hexdigest()

    def expected_android_paths(self):
        trees = ('packages/tala-mobile/', 'packages/tala-core/', 'packages/tala-web/', 'packages/tala-server/',
                 'packages/brand/')
        files = ('packages/tala-desktop/scripts/build-offline.cjs', 'packages/tala-desktop/scripts/checkin.cjs',
                 'tsconfig.base.json')
        listing = self.s.git(self.s.upstream, 'ls-tree', '-r', '--name-only', '--full-tree', self.s.demo2).splitlines()
        own = sorted(p for p in listing if p.startswith(trees) or p in files)
        return own, {n: f'packages/tala-mobile/build-workspace/{n}'
                     for n in ('package.json', 'pnpm-workspace.yaml', 'pnpm-lock.yaml', '.npmrc')}

    def test_build_apk_builds_the_demo_from_the_android_projection(self):
        r, apk, manifest, built = self.build()
        self.assertEqual(r.returncode, 0, r.stderr)
        record = json.loads((self.run_dir / 'android-projection.json').read_text())
        own, root_metadata = self.expected_android_paths()
        mapping = {f['path']: f['source'] for f in record['files']}
        self.assertEqual(sorted(p for p in mapping if p not in root_metadata), own, 'exactly the selected trees and files')
        self.assertEqual({p: mapping[p] for p in root_metadata}, root_metadata, 'root install metadata from build-workspace')
        self.assertEqual(sorted(p for p in mapping if '/' not in p), sorted([*root_metadata, 'tsconfig.base.json']))
        for name, source in root_metadata.items():
            self.assertEqual((self.projection / name).read_bytes(), (self.s.upstream / source).read_bytes())
        for absent in ('README.txt', 'deploy', 'docs', 'patches', 'scripts', 'packages/tala-desktop/src',
                       'packages/tala-desktop/scripts/other.cjs'):
            self.assertFalse((self.projection / absent).exists(), f'{absent} is not in the Android projection')
        self.assertTrue(all(f['sha256'] and f['oid'] for f in record['files']), 'every mapping carries its hashes')
        self.assertIn(f'build-demo.sh TALA_QVAC=unset in {self.projection}', self.s.calls(), 'ran inside the projection')
        self.assertIn('pnpm install --frozen-lockfile', self.s.calls())
        receipt = json.loads(built.read_text())
        lock = hashlib.sha256((self.s.upstream / root_metadata['pnpm-lock.yaml']).read_bytes()).hexdigest()
        self.assertTrue(receipt['operation'].startswith(f'tala-android-build demo version=1.0.0-demo.4 sha256={self.sha(apk)}'))
        for fact in (f"projection tree {record['tree']}", f'build-workspace lock {lock}', self.sha(apk), self.sha(manifest)):
            self.assertIn(fact, receipt['verification'])
        self.assertEqual(sorted(x['name'] for x in receipt['artifacts']),
                         sorted(['tala.apk', 'tala-apk.json', 'android-projection.json', 'android-lock-record.json',
                                 'android-generated-outputs.json', 'android-signing-preflight.json',
                                 'android-signer-check.json', 'fresh-before-build.json', 'fresh-before-receipt.json']))
        self.assertIn('existing-file preflight (metadata only; not cryptographic signer proof)', receipt['verification'])
        signer = json.loads((self.run_dir / 'android-signer-check.json').read_text())
        self.assertEqual((signer['demo1']['certificateSha256'], signer['candidate']['certificateSha256']), (['ab' * 32],) * 2)
        self.assertEqual({k: signer['candidate'][k] for k in ('package', 'versionCode', 'versionName')},
                         {'package': 'com.hiraia.tala.next', 'versionCode': '4', 'versionName': '1.0.0-demo.4'})
        self.assertEqual((signer['demo1']['versionCode'], signer['demo1']['versionName']), ('1', '1.0.0-demo.1'))
        locks = json.loads((self.run_dir / 'android-lock-record.json').read_text())
        self.assertEqual(locks['buildWorkspaceLock']['sha256'], lock)
        self.assertEqual(locks['rootLockNotUsed']['sha256'],
                         hashlib.sha256((self.s.upstream / 'pnpm-lock.yaml').read_bytes()).hexdigest())
        for variant in ('with-qvac', 'standard-check'):
            self.assertIn('out of scope', self.build(variant)[0].stderr)

    def assert_build_refused(self, r, says, *, built):
        self.assertEqual(r.returncode, 1)
        self.assertIn(says, r.stderr)
        ran = bool([c for c in self.s.calls() if c.startswith('build-demo.sh')])
        self.assertEqual(ran, built, 'whether build-demo.sh ran')
        self.assertFalse(self.run_dir and (self.run_dir / 'build-receipt.json').exists(), 'no receipt')
        self.s.log.write_text('')

    def test_build_apk_refuses_a_changed_mini_lock_after_install(self):
        self.assert_build_refused(self.build(FAKE_LOCK_CHANGE=1)[0], 'must stay byte-identical', built=False)

    def test_build_apk_refuses_missing_or_extra_projected_files(self):
        self.assert_build_refused(self.build(FAKE_INSTALL_REMOVE='packages/tala-core/index.ts')[0],
                                  'packages/tala-core/index.ts is missing', built=False)
        self.assert_build_refused(self.build(FAKE_INSTALL_ADD='packages/tala-mobile/stray.js')[0],
                                  'Files outside the commit', built=False)

    def test_build_apk_refuses_a_dirty_or_moved_source_between_preflight_and_build(self):
        moved = f"git -C {self.s.upstream} push -q --force {CANONICAL} {self.s.demo1}:refs/tags/tala-v1-demo.2"
        dirty = f"echo 'edited' >> {self.s.checkout}/README.txt"
        self.assert_build_refused(self.build(FAKE_DURING_INSTALL=moved)[0], 'mismatch', built=False)
        self.assertFalse((self.run_dir / 'fresh-before-build.json').exists())
        self.s.push('main', '--tags')  # put the tag back
        self.assert_build_refused(self.build(FAKE_DURING_INSTALL=dirty)[0], 'Dirty', built=False)
        self.s.git(self.s.checkout, 'checkout', '-q', '--', '.')
        self.assert_build_refused(self.build(FAKE_DURING_BUILD=dirty)[0], 'Dirty', built=True)  # before the receipt
        self.assertFalse((self.run_dir / 'fresh-before-receipt.json').exists())

    def test_build_apk_never_reads_a_key_path(self):
        keys = self.keys
        before = {n: (keys / n).stat() for n in ('tala-next-demo.keystore', 'tala-next-demo-signing.env')}
        OPENED.clear()
        RECORDING[0] = True
        try:
            r = self.build()[0]
        finally:
            RECORDING[0] = False
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertTrue(OPENED, 'the audit hook saw the wrapper open files')
        self.assertEqual([p for p in OPENED if str(keys) in os.path.abspath(p)], [], 'no key path was opened')
        for name, info in before.items():
            now = (keys / name).stat()
            self.assertEqual((now.st_mode, now.st_size, now.st_mtime_ns), (info.st_mode, info.st_size, info.st_mtime_ns))
        record = json.loads((self.run_dir / 'android-signing-preflight.json').read_text())
        self.assertEqual(sorted(record['signingFiles']['tala-next-demo.keystore']), ['bytes', 'exists', 'mode', 'mtime', 'path'],
                         'metadata only, no hash')

    def test_build_apk_permits_exactly_the_recipe_output_roots(self):
        r, *_ = self.build()
        self.assertEqual(r.returncode, 0, r.stderr)
        outputs = json.loads((self.run_dir / 'android-generated-outputs.json').read_text())
        for root in ('packages/tala-mobile/dist/', 'packages/tala-mobile/.expo/', 'packages/tala-mobile/android/',
                     'packages/tala-mobile/modules/tala-offline/android/src/main/assets/tala-offline/',
                     'packages/tala-mobile/modules/tala-offline/android/build/'):
            entries = outputs['roots'][root]['entries']
            self.assertTrue(entries and all(e['sha256'] and e['bytes'] for e in entries), root)
        self.assertIn('packages/tala-mobile/node_modules', outputs['nodeModules']['folders'])
        self.assertIn('node_modules', outputs['nodeModules']['folders'])

    def test_build_apk_refuses_source_or_config_added_outside_the_output_roots(self):
        for added in ('packages/tala-mobile/unreviewed-source.ts', 'packages/tala-web/next.config.extra.mjs',
                      'packages/tala-mobile/modules/tala-offline/android/src/main/java/org/hiraia/tala/offline/New.kt',
                      'packages/tala-mobile/distx/a.js', 'packages/tala-mobile/android.json', 'unreviewed.config.js'):
            with self.subTest(added):
                change = f"mkdir -p $(dirname {added}) && printf 'export const unreviewed = true;\\n' > {added}"
                self.assert_build_refused(self.build(FAKE_DURING_BUILD=change)[0], 'outside the generated outputs',
                                          built=True)

    def test_build_apk_refuses_missing_or_unsafe_signing_files_before_the_build(self):
        for name in ('tala-next-demo.keystore', 'tala-next-demo-signing.env'):
            for fault, says in (('missing', 'would create a NEW signing key'), ('mode 0644', 'mode 0600'),
                                ('a link', 'regular file of this user')):
                with self.subTest(name=name, fault=fault):
                    key = self.keys / name
                    kept = self.keys / f'{name}.kept'
                    key.rename(kept)
                    if fault == 'mode 0644':
                        shutil.copy(kept, key)
                        key.chmod(0o644)
                    elif fault == 'a link':
                        key.symlink_to(kept)
                    r, apk, _, _ = self.build()
                    self.assert_build_refused(r, says, built=False)
                    self.assertFalse((apk.parent / '.script-ran').exists(), 'build-demo.sh was never invoked')
                    key.unlink(missing_ok=True)
                    kept.rename(key)

    def test_build_apk_refuses_a_build_env_that_changes_the_tools(self):
        other = self.s.t / 'other-tools'
        other.mkdir()
        (other / 'node').write_text('#!/bin/bash\necho v24.21.0\n')
        (other / 'pnpm').write_text('#!/bin/bash\necho 9.15.4\n')
        for tool in ('node', 'pnpm'):
            (other / tool).chmod(0o755)
        for env_line, says in ((f'export PATH={other}:$PATH', 'After sourcing build-env.sh the tools are'),
                               ('export NODE_PATH=/elsewhere/node_modules', 'sets NODE_PATH'),
                               ('export TALA_DESKTOP_FIXTURE_WORKSPACE=/elsewhere', 'TALA_DESKTOP_FIXTURE_WORKSPACE'),
                               ('return 3', 'Sourcing ~/.config/hiraia/build-env.sh failed')):
            with self.subTest(env_line):
                (self.keys / 'build-env.sh').write_text(self.build_env + env_line + '\n')
                r, apk, _, _ = self.build()
                self.assert_build_refused(r, says, built=False)
                self.assertFalse((apk.parent / '.script-ran').exists())
        for tool, line in (('pnpm only', f'mkdir -p {self.s.t}/pnpm-only && cp {other}/pnpm {self.s.t}/pnpm-only/ && '
                                          f'export PATH={self.s.t}/pnpm-only:$PATH'),):
            (self.keys / 'build-env.sh').write_text(self.build_env + line + '\n')
            self.assert_build_refused(self.build()[0], 'After sourcing build-env.sh the tools are', built=False)

    def test_build_apk_requires_demo1_signer_and_identity(self):
        for extra, says in (({'FAKE_CANDIDATE_CERT': 'cd' * 32}, "not demo.1's"),
                            ({'FAKE_PACKAGE': 'com.example.other'}, 'The candidate package'),
                            ({'FAKE_VERSION_CODE': '3'}, 'The candidate versionCode'),
                            ({'FAKE_VERSION_NAME': '1.0.0-demo.9'}, 'The candidate versionName')):
            with self.subTest(extra):
                self.assert_build_refused(self.build(**extra)[0], says, built=True)
        r, apk, _, _ = self.build(expected_signer=self.s.t / 'missing.apk')
        self.assert_build_refused(r, 'is not the published demo.1 APK', built=False)
        self.assertFalse((apk.parent / '.script-ran').exists(), 'refused before the build')
        wrong = self.s.t / 'wrong.apk'
        wrong.write_bytes(b'not demo.1')
        r, apk, _, _ = self.build(expected_signer=wrong)
        self.assert_build_refused(r, 'is not the published demo.1 APK', built=False)
        self.assertFalse((apk.parent / '.script-ran').exists(), 'refused before the build')
        (self.sdk / 'build-tools/36.0.0/apksigner').unlink()
        self.assert_build_refused(self.build()[0], 'No executable apksigner', built=False)

    def test_build_apk_refuses_module_leaks_and_other_tools(self):
        for extra, says in (({'NODE_PATH': '/somewhere'}, 'NODE_PATH is set'),
                            ({'TALA_DESKTOP_FIXTURE_WORKSPACE': '/x'}, 'TALA_DESKTOP_FIXTURE_WORKSPACE is set'),
                            ({'FAKE_NODE_VERSION': 'v24.21.0'}, 'node on PATH is v24.21.0'),
                            ({'FAKE_PNPM_VERSION': '9.15.4'}, 'pnpm on PATH is 9.15.4')):
            self.assert_build_refused(self.build(**extra)[0], says, built=False)
        leaky = self.s.t / 'leaky'
        (leaky / 'node_modules').mkdir(parents=True)
        self.assert_build_refused(self.build(projection=leaky / 'projection')[0], 'would be visible to the build',
                                  built=False)

    def test_build_apk_refuses_another_output_folder_before_the_script_runs(self):
        r = self.s.hook('build-apk', '--variant', 'demo', '--out', str(self.s.t / 'custom'), '--evidence',
                        str(self.s.evidence), '--expected-signer-apk', str(self.demo1),
                        env=dict(self.env, FAKE_APK_OUT=str(self.s.t / 'custom')))
        self.assertIn('only /tmp/tala-apk is accepted', r.stderr, 'the real constant, before /tmp/tala-apk is touched')
        fixed = self.s.t / 'fixed'  # stands in for /tmp/tala-apk holding a retained pair
        fixed.mkdir()
        (fixed / 'tala.apk').write_bytes(b'retained apk')
        (fixed / 'tala-apk.json').write_bytes(b'{"retained": true}')
        r = self.build(out=self.s.t / 'custom', fixed=fixed)[0]
        self.assertIn('only', r.stderr)
        self.assertFalse((fixed / '.script-ran').exists(), 'the build script was not invoked')
        self.assertFalse([c for c in self.s.calls() if c.startswith('build-')], 'no build script, no signing key')
        self.assertEqual([(fixed / n).read_bytes() for n in ('tala.apk', 'tala-apk.json')],
                         [b'retained apk', b'{"retained": true}'], 'the retained pair is unchanged')
        r = self.build(fixed=fixed)[0]
        self.assertIn('still holds an earlier', r.stderr, 'the fixed folder itself is checked for stale outputs')
        self.assertFalse((fixed / '.script-ran').exists())

    def test_build_apk_refusals(self):
        for extra, says in (({'FAKE_MOBILE_FAIL': 1}, 'exited with 3'), ({'FAKE_BAD_MANIFEST': 1}, 'does not describe'),
                            ({'FAKE_BUILD_TOUCH_SOURCE': 1}, 'differs from the commit')):
            r = self.build(**extra)[0]
            self.assertEqual(r.returncode, 1)
            self.assertIn(says, r.stderr)
        self.env.pop('HIRAIA_CHECKIN_REVIEW')
        r, *_ = self.build()
        self.assertIn('HIRAIA_CHECKIN_REVIEW', r.stderr)

    def test_publishes_reads_back_both_addresses_and_rolls_back_to_a_retained_pair(self):
        _, a_apk, a_manifest, a_built = self.build()
        r = self.publish(a_apk, a_manifest, a_built)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(self.live(), [a_apk.read_bytes(), a_manifest.read_bytes()])
        receipt_a = self.latest('publish')
        done = json.loads(receipt_a.read_text())
        proof = done['artifacts'][0]['readBack']
        self.assertEqual((proof['stableAlias']['url'], proof['cacheBust']['url']),
                         (f'{self.https.base}/tala.apk', f'{self.https.base}/tala.apk?sha256={self.sha(a_apk)}'))
        self.assertTrue(proof['stableAlias']['tlsVerified'] and 'curl' in proof['stableAlias']['client'])
        self.assertEqual(done['preflight']['tala']['beforeSwap']['source']['commit'], self.s.demo2)
        _, b_apk, b_manifest, b_built = self.build()
        self.assertIn('not the expected absent', self.publish(b_apk, b_manifest, b_built).stderr, 'compare-and-swap')
        self.assertEqual(self.publish(b_apk, b_manifest, b_built, expected=self.sha(a_apk)).returncode, 0)
        receipt_b = self.latest('publish')
        self.assertEqual(self.live(), [b_apk.read_bytes(), b_manifest.read_bytes()])
        r = self.rollback(receipt_a, self.sha(b_apk))
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(self.live(), [a_apk.read_bytes(), a_manifest.read_bytes()], 'exactly the retained bytes')
        kept = next((self.s.t / 'evidence/apk').glob(self.sha(b_apk) + '.*'))
        (kept / 'tala.apk').chmod(0o644)
        (kept / 'tala.apk').write_bytes(b'changed')
        r = self.rollback(receipt_b, self.sha(a_apk))
        self.assertIn('not byte-identical', r.stderr)
        (self.dest / '.promotion-lock').mkdir()
        self.assertIn('Another publication holds', self.rollback(receipt_a, self.sha(a_apk)).stderr)
        self.assertEqual(self.live(), [a_apk.read_bytes(), a_manifest.read_bytes()], 'nothing moved')

    def test_refuses_what_the_gate_or_the_build_receipt_does_not_cover(self):
        _, apk, manifest, built = self.build(ref='refs/heads/main')
        other = self.s.t / 'other'
        other.mkdir()
        shutil.copy(manifest, other / 'tala-apk.json')
        (other / 'tala.apk').write_bytes(b'not the build')
        self.assertIn('not the file its build receipt recorded', self.publish(other / 'tala.apk', other / 'tala-apk.json', built).stderr)
        env = dict(self.env)
        del env['HIRAIA_CHECKIN_REVIEW']
        self.assertIn('HIRAIA_CHECKIN_REVIEW', self.publish(apk, manifest, built, env=env).stderr)
        qvac = self.s.t / 'as-qvac'  # the demo build offered under the QVAC names: its receipt is for another variant
        qvac.mkdir()
        shutil.copy(apk, qvac / 'tala-with-qvac.apk')
        shutil.copy(manifest, qvac / 'tala-with-qvac-apk.json')
        self.assertIn('Not a build receipt of the Tala Android with-qvac build',
                      self.publish(qvac / 'tala-with-qvac.apk', qvac / 'tala-with-qvac-apk.json', built).stderr)
        (self.s.upstream / 'later.txt').write_text('later\n')
        self.s.commit('later')
        self.s.push('main')  # the APK's source ref moved on: a historic build no longer matches it
        r = self.publish(apk, manifest, built)
        self.assertEqual(r.returncode, 1)
        self.assertIn('mismatch', r.stderr)
        self.assertEqual(sorted(p.name for p in self.dest.iterdir()), [], 'nothing published')

    def test_a_stale_stable_alias_puts_back_the_previous_pair(self):
        _, a_apk, a_manifest, a_built = self.build()
        self.assertEqual(self.publish(a_apk, a_manifest, a_built).returncode, 0)
        stale = self.s.t / 'stale'
        shutil.copytree(self.dest, stale)
        self.https.stable = stale  # a cache still serving the old files at /download/tala.apk; the cache-bust is fresh
        _, b_apk, b_manifest, b_built = self.build()
        r = self.publish(b_apk, b_manifest, b_built, expected=self.sha(a_apk))
        self.assertEqual(r.returncode, 1)
        self.assertIn('does not serve the recorded tala.apk', r.stderr)
        self.assertIn('the files that were live before are back', r.stderr)
        self.assertEqual(self.live(), [a_apk.read_bytes(), a_manifest.read_bytes()])
        self.assertTrue(json.loads(self.latest('publish', 'recovery.json').read_text())['restored'])

    def in_process(self, apk, manifest, built, expected):
        """The adapter in process, for fault injection inside one publication."""
        mod, gate = self.adapter()
        a = argparse.Namespace(apk=str(apk), manifest=str(manifest), build_receipt=str(built), dest=str(self.dest),
                               retained=str(self.s.t / 'evidence/apk'), evidence=str(self.s.evidence),
                               base_url=self.https.base, expected_live_sha256=expected, root=self.s.checkout,
                               run_dir=None)
        return mod, gate, a

    def test_a_failed_second_write_puts_back_the_previous_pair(self):
        _, a_apk, a_manifest, a_built = self.build()
        self.assertEqual(self.publish(a_apk, a_manifest, a_built).returncode, 0)
        _, b_apk, b_manifest, b_built = self.build()
        mod, gate, a = self.in_process(b_apk, b_manifest, b_built, self.sha(a_apk))
        real, writes = mod.put, []

        def flaky(src, dst, expected):
            writes.append(dst.name)
            if len(writes) == 2:
                raise OSError('disk full (injected on the second write)')
            real(src, dst, expected)

        with patch.dict(os.environ, self.env, clear=True), patch.object(mod, 'put', flaky):
            with self.assertRaises(mod.Refused) as caught:
                mod.publish_apk(gate, self.s.checkout, a)
        self.assertIn('the files that were live before are back', str(caught.exception))
        self.assertEqual(writes[:2], ['tala.apk', 'tala-apk.json'])
        self.assertEqual(self.live(), [a_apk.read_bytes(), a_manifest.read_bytes()], 'the half-new pair was undone')

    def test_a_pair_changed_after_preflight_is_not_replaced(self):
        _, a_apk, a_manifest, a_built = self.build()
        self.assertEqual(self.publish(a_apk, a_manifest, a_built).returncode, 0)
        _, b_apk, b_manifest, b_built = self.build()
        mod, gate, a = self.in_process(b_apk, b_manifest, b_built, self.sha(a_apk))
        real = mod.retain

        def meanwhile(store, apk, manifest, expected=None):
            kept = real(store, apk, manifest, expected=expected)
            (self.dest / 'tala.apk').write_bytes(b'written by someone else meanwhile')
            return kept

        with patch.dict(os.environ, self.env, clear=True), patch.object(mod, 'retain', meanwhile):
            with self.assertRaises(mod.Refused) as caught:
                mod.publish_apk(gate, self.s.checkout, a)
        self.assertIn('changed since preflight', str(caught.exception))
        self.assertEqual((self.dest / 'tala.apk').read_bytes(), b'written by someone else meanwhile', 'not ours')
        self.assertFalse((self.dest / '.promotion-lock').exists(), 'the lock is released')

    def test_retain_refuses_a_file_changed_during_the_copy(self):
        _, apk, manifest, _ = self.build()
        mod, _ = self.adapter()
        store, real_copy = self.s.t / 'evidence/apk', mod.shutil.copyfile
        want = [mod.digest(apk), mod.digest(manifest)]

        def change_then_copy(src, dst, *args, **kwargs):  # the source changes between its digest and the copy
            if Path(src) == apk:
                Path(src).write_bytes(b'swapped in after the digest was taken')
            return real_copy(src, dst, *args, **kwargs)

        with patch.object(mod.shutil, 'copyfile', change_then_copy):
            with self.assertRaises(mod.Refused) as caught:
                mod.retain(store, apk, manifest, expected=want)
        self.assertIn('changed while it was copied', str(caught.exception))
        name = f"{want[0]['sha256']}.{want[1]['sha256']}"
        self.assertFalse((store / name).exists(), 'nothing retained under the receipt name')
        attempts = list(store.glob(f'.{name}.refused-*'))
        self.assertEqual(len(attempts), 1, 'the incomplete attempt is kept as evidence')
        self.assertIn('changed between its digest and the copy', (attempts[0] / 'REFUSED.json').read_text())

    def test_publish_refuses_a_retained_file_changed_after_retention(self):
        _, a_apk, a_manifest, a_built = self.build()
        self.assertEqual(self.publish(a_apk, a_manifest, a_built).returncode, 0)
        _, b_apk, b_manifest, b_built = self.build()
        mod, gate, a = self.in_process(b_apk, b_manifest, b_built, self.sha(a_apk))
        real_retain, real_put, writes = mod.retain, mod.put, []

        def retain_then_change(store, apk, manifest, expected=None):
            kept = real_retain(store, apk, manifest, expected=expected)
            if Path(apk) == b_apk:  # the new pair's retained APK is changed after a successful retention
                (kept / 'tala.apk').chmod(0o644)
                (kept / 'tala.apk').write_bytes(b'changed after retention')
            return kept

        def counted(src, dst, expected):
            writes.append(dst.name)
            real_put(src, dst, expected)

        with patch.dict(os.environ, self.env, clear=True), patch.object(mod, 'retain', retain_then_change), \
                patch.object(mod, 'put', counted):
            with self.assertRaises(mod.Refused) as caught:
                mod.publish_apk(gate, self.s.checkout, a)
        self.assertIn('not the recorded file any more', str(caught.exception))
        self.assertEqual(writes, [], 'refused before any live write')
        self.assertEqual(self.live(), [a_apk.read_bytes(), a_manifest.read_bytes()], 'the live pair is unchanged')

    # --- the published bytes must be the receipt's: never re-baselined to what landed -------------------------------

    CORRUPTIONS = {'different bytes': lambda data: data + b' and more',
                   'same length': lambda data: data[:-1] + bytes([data[-1] ^ 0xFF])}

    def two_publications(self):
        """A then B published for real; returns both, with the receipts of their publications."""
        _, a_apk, a_manifest, a_built = self.build()
        self.assertEqual(self.publish(a_apk, a_manifest, a_built).returncode, 0)
        receipt_a = self.latest('publish')
        _, b_apk, b_manifest, b_built = self.build()
        return (a_apk, a_manifest, a_built, receipt_a), (b_apk, b_manifest, b_built)

    def rollback_in_process(self, receipt, expected):
        mod, gate = self.adapter()
        a = argparse.Namespace(recovery_receipt=str(receipt), dest=str(self.dest), retained=str(self.s.t / 'evidence/apk'),
                               evidence=str(self.s.evidence), base_url=self.https.base, expected_live_sha256=expected,
                               root=self.s.checkout, run_dir=None)
        return mod, gate, a, mod.rollback_apk

    def publish_in_process(self, apk, manifest, built, expected):
        mod, gate, a = self.in_process(apk, manifest, built, expected)
        return mod, gate, a, mod.publish_apk

    def assert_refused_and_previous_live(self, run, *, previous, says):
        mod, gate, a, operation, corrupt_where = run
        with patch.dict(os.environ, self.env, clear=True), corrupt_where(mod):
            with self.assertRaises(mod.Refused) as caught:
                operation(gate, self.s.checkout, a)
        self.assertIn(says, str(caught.exception))
        self.assertFalse((a.run_dir / 'receipt.json').exists(), 'no successful receipt')
        self.assertEqual(self.live(), [p.read_bytes() for p in previous], 'the prior live pair is back, exactly')

    def corrupt_after_rename(self, corruption):
        """Bytes in the destination change after put() has renamed its checked copy into place."""
        def where(mod):
            real = mod.put

            def put_then_corrupt(src, dst, expected):
                real(src, dst, expected)
                if dst.name == 'tala.apk' and not getattr(put_then_corrupt, 'done', False):
                    put_then_corrupt.done = True
                    dst.write_bytes(corruption(dst.read_bytes()))
            return patch.object(mod, 'put', put_then_corrupt)
        return where

    def corrupt_staging_copy(self, corruption):
        """Bytes change in the staged temporary copy, before put() renames it."""
        def where(mod):
            real = mod.shutil.copyfile

            def copy_then_corrupt(src, dst, *args, **kwargs):
                result = real(src, dst, *args, **kwargs)
                if Path(dst).name == '.tala.apk.tala-new' and not getattr(copy_then_corrupt, 'done', False):
                    copy_then_corrupt.done = True
                    Path(dst).write_bytes(corruption(Path(dst).read_bytes()))
                return result
            return patch.object(mod.shutil, 'copyfile', copy_then_corrupt)
        return where

    def test_publish_never_accepts_corrupted_published_bytes(self):
        for kind, corruption in self.CORRUPTIONS.items():
            for where, says in ((self.corrupt_after_rename, 'not the recorded'),
                                (self.corrupt_staging_copy, 'staged copy of tala.apk is not the expected file')):
                with self.subTest(kind=kind, where=where.__name__):
                    self.setUp()
                    (a_apk, a_manifest, _, _), (b_apk, b_manifest, b_built) = self.two_publications()
                    run = self.publish_in_process(b_apk, b_manifest, b_built, self.sha(a_apk)) + (where(corruption),)
                    self.assert_refused_and_previous_live(run, previous=(a_apk, a_manifest), says=says)

    def test_rollback_never_accepts_corrupted_published_bytes(self):
        for kind, corruption in self.CORRUPTIONS.items():
            for where, says in ((self.corrupt_after_rename, 'not the recorded'),
                                (self.corrupt_staging_copy, 'staged copy of tala.apk is not the expected file')):
                with self.subTest(kind=kind, where=where.__name__):
                    self.setUp()
                    (_, _, _, receipt_a), (b_apk, b_manifest, b_built) = self.two_publications()
                    self.assertEqual(self.publish(b_apk, b_manifest, b_built, expected=self.sha(self.live_apk())).returncode, 0)
                    run = self.rollback_in_process(receipt_a, self.sha(b_apk)) + (where(corruption),)
                    self.assert_refused_and_previous_live(run, previous=(b_apk, b_manifest), says=says)

    def live_apk(self):
        return self.dest / 'tala.apk'


if __name__ == '__main__':
    unittest.main()
