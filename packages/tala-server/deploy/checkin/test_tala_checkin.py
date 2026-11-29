"""Tala's check-in hooks, end to end in a sandbox: a fixture repository carrying the real deploy kit and the frozen
gate, a local bare remote standing in for GitHub (through a URL rewrite in a throwaway Git config), a fake host root,
and fake pnpm/systemctl/curl/chown/journalctl that only log. No network, no root, nothing outside a temporary folder.

    python3 -I -B packages/tala-server/deploy/checkin/test_tala_checkin.py
"""
import hashlib
import http.server
import json
import os
from pathlib import Path
import shutil
import ssl
import subprocess
import tempfile
import threading
import unittest

REPO = Path(__file__).resolve().parents[4]
HOOK = 'packages/tala-server/deploy/checkin/tala_checkin.py'
KIT = ['deploy/checkin_gate.py', 'deploy/checkin-policy.json', 'deploy/test_checkin_gate.py',
       'packages/tala-server/deploy/deploy.sh', HOOK]
CANONICAL = 'https://github.com/helloluis/hiraia'

FAKES = {
    'pnpm': r'''echo "pnpm $*" >> "$FAKE_LOG"
if [ "${1:-}" = build ]; then
  mkdir -p .next/server .next/cache
  id="build-$(date +%s%N)"; echo "$id" > .next/BUILD_ID
  echo "page $id" > .next/server/page.js; echo runtime > .next/cache/fetch
  [ -z "${FAKE_DIRTY_BUILD:-}" ] || echo touched >> package.json
  [ -z "${FAKE_TAMPER:-}" ] || echo tampered >> "$FAKE_TAMPER"
fi''',
    'systemctl': 'echo "systemctl $*" >> "$FAKE_LOG"',
    'journalctl': 'echo "journalctl $*" >> "$FAKE_LOG"',
    'chown': 'echo "chown $*" >> "$FAKE_LOG"',
    'curl': r'''echo "curl $*" >> "$FAKE_LOG"
live="$(basename "$(readlink -f "$TALA_ROOT/current")")"
case " ${FAKE_UNHEALTHY:-} " in *" $live "*) exit 7;; esac
out=/dev/stdout; while [ $# -gt 0 ]; do [ "$1" = -o ] && out="$2"; shift; done
printf '{"ok":true,"build":"%s"}\n' "$live" > "$out"''',
}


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
                         'TALA_HEALTH_TRIES': '2', 'FAKE_LOG': str(self.log)}
        # History: base -> tala-v1-demo.1 (the kit) -> tala-v1-demo.2 (a web change); main is at demo.2.
        self.git(self.upstream, 'init', '-q')
        (self.upstream / 'README.txt').write_text('fixture\n')
        self.base = self.commit('base')
        for rel in KIT:
            (self.upstream / rel).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(REPO / rel, self.upstream / rel)
        (self.upstream / '.gitignore').write_text('node_modules/\n__pycache__/\n')
        web = self.upstream / 'packages/tala-web'
        web.mkdir(parents=True)
        (web / '.gitignore').write_text('.next/\n')
        (web / 'package.json').write_text('{"name": "@hiraia/tala-web"}\n')
        (self.upstream / 'docs').mkdir()
        (self.upstream / 'docs/notes.txt').write_text('notes\n')
        self.demo1 = self.commit('tala-v1-demo.1', tag='tala-v1-demo.1')
        (web / 'package.json').write_text('{"name": "@hiraia/tala-web", "version": "2"}\n')
        self.demo2 = self.commit('tala-v1-demo.2', tag='tala-v1-demo.2')
        self.git(t, 'init', '-q', '--bare', str(self.remote))
        self.push()
        self.git(t, 'clone', '-q', CANONICAL, str(self.checkout))

    def git(self, cwd, *args):
        return subprocess.run(['git', '-C', str(cwd), *args], env=self.base_env, check=True, capture_output=True,
                              text=True).stdout.strip()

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


class WebDeploy(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.s = Sandbox(tmp.name)

    def first_release(self):
        r, _ = self.s.deploy_tag('tala-v1-demo.1', self.s.base)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.s.log.write_text('')  # only what follows counts

    def assert_nothing_staged(self, r, *, says):
        self.assertNotEqual(r.returncode, 0)
        self.assertIn(says, r.stderr)
        self.assertFalse((self.s.root / 'releases/tala-v1-demo.2').exists(), 'no release staged')
        self.assertEqual(self.s.calls(), [], 'no build, chown, restart or health call')
        self.assertEqual(self.s.live(), 'tala-v1-demo.1', 'current unchanged')
        self.assertEqual((self.s.root / 'build.env').read_text(), 'TALA_BUILD_ID=tala-v1-demo.1\n')

    def test_deploys_the_reviewed_tag_and_writes_a_receipt(self):
        self.first_release()
        r, _ = self.s.deploy_tag('tala-v1-demo.2', self.s.demo1)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(self.s.live(), 'tala-v1-demo.2')
        receipt = self.s.record('tala-v1-demo.2', 'receipt.json')
        self.assertEqual((receipt['commit'], receipt['remote']['ref']), (self.s.demo2, 'refs/tags/tala-v1-demo.2'))
        self.assertEqual(receipt['operation'],
                         f"tala-web-deploy tag=tala-v1-demo.2 release={self.s.root / 'releases/tala-v1-demo.2'}")
        self.assertEqual([c.split()[0] for c in self.s.calls()][:4], ['pnpm', 'pnpm', 'chown', 'systemctl'])

    def test_refuses_without_a_review(self):
        self.first_release()
        self.s.at('tala-v1-demo.2')
        r = self.s.deploy('tala-v1-demo.2', env=self.s.env('tala-v1-demo.2'))
        self.assert_nothing_staged(r, says='HIRAIA_CHECKIN_REVIEW')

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
        r = self.s.deploy('tala-v1-demo.2', env=self.s.env('tala-v1-demo.2', review))
        self.assert_nothing_staged(r, says='not at tala-v1-demo.2')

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
        r = self.s.deploy('tala-v1-demo.2', env=self.s.env('tala-v1-demo.2', review))
        self.assert_nothing_staged(r, says='skip-worktree')

    def test_refuses_when_the_remote_tag_moved(self):
        self.first_release()
        review = self.s.review('tala-v1-demo.2', self.s.demo1)
        self.s.push(f'{self.s.demo1}:refs/tags/tala-v1-demo.2')
        r = self.s.deploy('tala-v1-demo.2', env=self.s.env('tala-v1-demo.2', review))
        self.assert_nothing_staged(r, says='mismatch')

    def test_refuses_a_review_kept_inside_the_checkout(self):
        self.first_release()
        review = self.s.review('tala-v1-demo.2', self.s.demo1)
        inside = self.s.checkout / '.git' / 'review.json'
        shutil.copy(review, inside)
        r = self.s.deploy('tala-v1-demo.2', env=self.s.env('tala-v1-demo.2', inside))
        self.assert_nothing_staged(r, says='outside the source checkout')

    def test_refuses_a_copied_script(self):
        self.first_release()
        review = self.s.review('tala-v1-demo.2', self.s.demo1)
        copy = self.s.t / 'copied'
        (copy / 'checkin').mkdir(parents=True)
        shutil.copy2(self.s.checkout / 'packages/tala-server/deploy/deploy.sh', copy / 'deploy.sh')
        shutil.copy2(self.s.checkout / HOOK, copy / 'checkin/tala_checkin.py')
        r = self.s.deploy('tala-v1-demo.2', env=self.s.env('tala-v1-demo.2', review), script=copy / 'deploy.sh')
        self.assert_nothing_staged(r, says='not a copy')
        r = self.s.py(copy / 'checkin/tala_checkin.py', 'finish', '--run', str(self.s.t / 'x'))
        self.assertIn('not a copy', r.stderr)

    def test_refuses_a_gate_other_than_the_frozen_one(self):
        self.first_release()
        gate = self.s.upstream / 'deploy/checkin_gate.py'
        gate.write_text(gate.read_text() + '# changed\n')
        self.s.commit('changed gate', tag='tala-v1-demo.3')
        self.s.push()
        r, _ = self.s.deploy_tag('tala-v1-demo.3', self.s.demo1)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn('not the frozen shared gate', r.stderr)
        self.assertFalse((self.s.root / 'releases/tala-v1-demo.3').exists())
        self.assertEqual((self.s.calls(), self.s.live()), ([], 'tala-v1-demo.1'))

    def test_refuses_to_rebuild_the_live_release(self):
        self.first_release()
        r = self.s.deploy('tala-v1-demo.1', env=self.s.env('tala-v1-demo.1', self.s.reviews / 'tala-v1-demo.1.json'))
        self.assertNotEqual(r.returncode, 0)
        self.assertIn('already live', r.stderr)
        self.assertEqual(self.s.calls(), [])

    def test_a_build_that_changes_source_is_never_switched_to(self):
        self.first_release()
        r, _ = self.s.deploy_tag('tala-v1-demo.2', self.s.demo1, FAKE_DIRTY_BUILD=1)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn('Dirty', r.stderr)
        self.assertEqual(self.s.live(), 'tala-v1-demo.1')
        self.assertIn('pnpm build', self.s.calls())
        self.assertNotIn('systemctl restart tala', self.s.calls())

    def test_an_unhealthy_release_puts_back_exactly_the_previous_one(self):
        self.first_release()
        r, _ = self.s.deploy_tag('tala-v1-demo.2', self.s.demo1, FAKE_UNHEALTHY='tala-v1-demo.2')
        self.assertEqual(r.returncode, 1, r.stderr)
        self.assertEqual(self.s.live(), 'tala-v1-demo.1')
        self.assertEqual((self.s.root / 'build.env').read_text(), 'TALA_BUILD_ID=tala-v1-demo.1\n')
        recovery = self.s.record('tala-v1-demo.2', 'recovery.json')
        self.assertTrue(recovery['healthy'])
        self.assertEqual(Path(recovery['restored']['path']).name, 'tala-v1-demo.1')
        self.assertEqual(self.s.records('tala-v1-demo.2', 'receipt.json'), [], 'no receipt for an abandoned release')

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

    def test_rollback_needs_the_matching_receipt_and_unchanged_bytes(self):
        self.first_release()
        receipt1 = self.s.records('tala-v1-demo.1', 'receipt.json')[0]
        r, review2 = self.s.deploy_tag('tala-v1-demo.2', self.s.demo1)
        self.assertEqual(r.returncode, 0, r.stderr)
        receipt2 = self.s.records('tala-v1-demo.2', 'receipt.json')[0]
        env = self.s.env('tala-v1-demo.2', review2)  # the tooling checkout is at tala-v1-demo.2
        self.s.log.write_text('')
        self.assertEqual(self.s.deploy('--rollback', 'tala-v1-demo.1', env=env).returncode, 2, 'a receipt is required')
        r = self.s.deploy('--rollback', 'tala-v1-demo.1', '--recovery-receipt', str(receipt2), env=env)
        self.assertEqual(r.returncode, 1)
        self.assertIn('not the validated deploy of this retained release', r.stderr)
        page = self.s.root / 'releases/tala-v1-demo.1/packages/tala-web/.next/server/page.js'
        original = page.read_bytes()
        page.write_bytes(original + b'changed')
        r = self.s.deploy('--rollback', 'tala-v1-demo.1', '--recovery-receipt', str(receipt1), env=env)
        self.assertEqual(r.returncode, 1)
        self.assertIn('not byte-identical', r.stderr)
        page.write_bytes(original)
        self.assertEqual((self.s.calls(), self.s.live()), ([], 'tala-v1-demo.2'), 'refusals switch nothing')
        r = self.s.deploy('--rollback', 'tala-v1-demo.1', '--recovery-receipt', str(receipt1), env=env)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(self.s.live(), 'tala-v1-demo.1')
        self.assertFalse([c for c in self.s.calls() if c.startswith('pnpm')], 'a rollback never builds')
        done = self.s.record('tala-v1-demo.1', 'receipt.json', rollback=True)
        self.assertTrue(done['operation'].startswith('tala-web-rollback tag=tala-v1-demo.1 '))
        self.assertEqual(done['preflight']['tala']['recoveryReceipt']['sha256'],
                         hashlib.sha256(receipt1.read_bytes()).hexdigest())


class Https:
    """A local HTTPS server standing in for https://tala.hiraia.org/download (self-signed for localhost)."""

    def __init__(self, tmp, served):
        self.cert, key, self.served = tmp / 'cert.pem', tmp / 'key.pem', served
        subprocess.run(['openssl', 'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes',
                        '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost',
                        '-keyout', str(key), '-out', str(self.cert)], check=True, capture_output=True)
        outer = self

        class Handler(http.server.SimpleHTTPRequestHandler):
            def translate_path(self, path):
                return str(outer.served / path.split('?', 1)[0].rsplit('/', 1)[-1])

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


class AndroidPublication(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.s = Sandbox(tmp.name)
        self.review = self.s.review('tala-v1-demo.2', self.s.demo1)  # the checkout is at tala-v1-demo.2
        self.dest = self.s.t / 'www/download'
        self.dest.mkdir(parents=True)
        self.https = Https(self.s.t, self.dest)
        self.addCleanup(self.https.close)
        self.env = self.s.env('tala-v1-demo.2', self.review, SSL_CERT_FILE=self.https.cert)

    def build(self, version, ref='tala-v1-demo.2', describe=True):
        """An APK built under the gate: verify before the build, finish with both files after it."""
        out = self.s.t / f'apk-{version}'
        out.mkdir()
        apk, manifest = out / 'tala.apk', out / 'tala-apk.json'
        apk.write_bytes(os.urandom(4096) + version.encode())
        manifest.write_text(json.dumps({
            'file': '/download/tala.apk', 'version': version, 'versionCode': 2, 'buildDate': '2026-11-29T00:00:00Z',
            'sha256': hashlib.sha256(apk.read_bytes()).hexdigest() if describe else '0' * 64,
            'bytes': apk.stat().st_size, 'minAndroid': '8.0', 'applicationId': 'com.hiraia.tala.next'}))
        gate, env = self.s.checkout / 'deploy/checkin_gate.py', dict(self.env, HIRAIA_RELEASE_REF=self.s.env(ref)['HIRAIA_RELEASE_REF'])
        root = ('--root', str(self.s.checkout))
        self.s.py(gate, *root, 'verify', '--expected-commit', self.s.demo2, '--output', str(out / 'pre.json'),
                  env=env, check=True)
        self.s.py(gate, *root, 'finish', '--preflight', str(out / 'pre.json'), '--output', str(out / 'built.json'),
                  '--artifact', str(apk), '--artifact', str(manifest), '--operation', f'tala-android-build {version}',
                  '--verification', 'fixture build', env=env, check=True)
        return apk, manifest, out / 'built.json'

    def places(self):
        return ('--dest', str(self.dest), '--retained', str(self.s.t / 'evidence/apk'), '--evidence',
                str(self.s.evidence), '--base-url', self.https.base)

    def publish(self, apk, manifest, built, env=None):
        return self.s.py(self.s.checkout / HOOK, 'publish-apk', '--apk', str(apk), '--manifest', str(manifest),
                         '--build-receipt', str(built), *self.places(), env=env or self.env)

    def rollback(self, receipt):
        return self.s.py(self.s.checkout / HOOK, 'rollback-apk', '--recovery-receipt', str(receipt), *self.places(),
                         env=self.env)

    def latest(self, kind, name='receipt.json'):
        return sorted((self.s.evidence / 'android').glob(f'*-{kind}/{name}'))[-1]

    def live(self):
        return [(self.dest / n).read_bytes() for n in ('tala.apk', 'tala-apk.json')]

    def test_publishes_a_gated_build_and_rolls_back_to_a_retained_pair(self):
        a = self.build('1.0.0-demo.2')
        r = self.publish(*a)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(self.live(), [a[0].read_bytes(), a[1].read_bytes()])
        receipt_a = self.latest('publish')
        done = json.loads(receipt_a.read_text())
        self.assertEqual([x['verification'] for x in done['artifacts']], ['https-full-readback'] * 2)
        self.assertEqual(done['preflight']['tala']['source']['commit'], self.s.demo2)
        b = self.build('1.0.0-demo.3')
        self.assertEqual(self.publish(*b).returncode, 0)
        receipt_b = self.latest('publish')
        self.assertEqual(self.live(), [b[0].read_bytes(), b[1].read_bytes()])
        r = self.rollback(receipt_a)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(self.live(), [a[0].read_bytes(), a[1].read_bytes()], 'exactly the retained bytes')
        kept = next((self.s.t / 'evidence/apk').glob(hashlib.sha256(b[0].read_bytes()).hexdigest() + '.*'))
        (kept / 'tala.apk').chmod(0o644)
        (kept / 'tala.apk').write_bytes(b'changed')
        r = self.rollback(receipt_b)
        self.assertEqual(r.returncode, 1)
        self.assertIn('not byte-identical', r.stderr)
        self.assertEqual(self.live(), [a[0].read_bytes(), a[1].read_bytes()], 'nothing moved')

    def test_refuses_what_the_gate_or_the_build_receipt_does_not_cover(self):
        apk, manifest, built = self.build('1.0.0-demo.2', ref='refs/heads/main')
        other = self.s.t / 'other'
        other.mkdir()
        shutil.copy(manifest, other / 'tala-apk.json')
        (other / 'tala.apk').write_bytes(b'not the build')
        r = self.publish(other / 'tala.apk', other / 'tala-apk.json', built)
        self.assertIn('not the file its build receipt recorded', r.stderr)
        env = dict(self.env)
        del env['HIRAIA_CHECKIN_REVIEW']
        self.assertIn('HIRAIA_CHECKIN_REVIEW', self.publish(apk, manifest, built, env=env).stderr)
        self.assertIn('does not describe', self.publish(*self.build('1.0.0-demo.9', describe=False)).stderr)
        (self.s.upstream / 'later.txt').write_text('later\n')
        self.s.commit('later')
        self.s.push('main')  # the APK's source ref moved on: a historic build no longer matches it
        r = self.publish(apk, manifest, built)
        self.assertEqual(r.returncode, 1)
        self.assertIn('mismatch', r.stderr)
        self.assertEqual(list(self.dest.iterdir()), [], 'nothing published')

    def test_a_failed_read_back_puts_back_the_previous_pair(self):
        a = self.build('1.0.0-demo.2')
        self.assertEqual(self.publish(*a).returncode, 0)
        stale = self.s.t / 'stale'
        shutil.copytree(self.dest, stale)
        self.https.served = stale  # a cache still serving the old files
        r = self.publish(*self.build('1.0.0-demo.3'))
        self.assertEqual(r.returncode, 1)
        self.assertIn('the files that were live before are back', r.stderr)
        self.assertEqual(self.live(), [a[0].read_bytes(), a[1].read_bytes()])
        self.assertTrue(json.loads(self.latest('publish', 'recovery.json').read_text())['restored'])


if __name__ == '__main__':
    unittest.main()
