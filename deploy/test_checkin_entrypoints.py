"""Exercise real entrypoint rejection before any deployment command, in isolation."""
import os
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
import shlex
import sys

import checkin_gate as gate


ROOT = Path(__file__).resolve().parents[1]


class EntrypointTests(unittest.TestCase):
    def test_installers_reject_dirty_tree_before_mutation(self):
        with tempfile.TemporaryDirectory() as temp:
            base = Path(temp)
            repo = base / 'source'
            (repo / 'deploy').mkdir(parents=True)
            for name in ['checkin_gate.py', 'checkin-policy.json', 'checkin-shell.sh', 'update.sh']:
                shutil.copy2(ROOT / 'deploy' / name, repo / 'deploy' / name)
            for name in ['voice-demo', 'crm', 'vps-monitor']:
                (repo / 'deploy' / name).mkdir()
                shutil.copy2(ROOT / 'deploy' / name / 'install.sh', repo / 'deploy' / name / 'install.sh')
            (repo / 'tools/pilot-telemetry').mkdir(parents=True)
            shutil.copy2(ROOT / 'tools/pilot-telemetry/build-server.sh', repo / 'tools/pilot-telemetry/build-server.sh')
            subprocess.run(['git', 'init', str(repo)], check=True, capture_output=True)
            # Dirty file is intentional; the guard must run before any command below.
            marker = base / 'MUTATION'
            bin_dir = base / 'bin'
            bin_dir.mkdir()
            for executable in ['ssh', 'scp', 'pm2', 'pnpm', 'curl', 'systemctl']:
                stub = bin_dir / executable
                stub.write_text('#!/bin/sh\ntouch "$TEST_MUTATION_MARKER"\nexit 99\n')
                stub.chmod(0o755)
            env = {**os.environ, 'PATH': str(bin_dir) + os.pathsep + os.environ['PATH'],
                   'HIRAIA_BUILD_ID': 'isolated-fixture',
                   'HIRAIA_CHECKIN_OUTPUT': str(base / 'receipt.json'), 'TEST_MUTATION_MARKER': str(marker)}
            for script in ['deploy/update.sh', 'deploy/voice-demo/install.sh',
                           'deploy/crm/install.sh', 'deploy/vps-monitor/install.sh',
                           'tools/pilot-telemetry/build-server.sh']:
                with self.subTest(script=script):
                    result = subprocess.run(['bash', str(repo / script)], env=env, text=True, capture_output=True)
                    self.assertNotEqual(result.returncode, 0)
                    self.assertIn('Dirty release tree', result.stderr)
                    self.assertFalse(marker.exists())
                    self.assertFalse((base / 'receipt.json').exists())

    def test_telemetry_build_binds_real_pushed_source_and_output(self):
        # Only compiler and remote location are fixtures. The actual shell entry,
        # common review/ref checks and final receipt run in child processes.
        with tempfile.TemporaryDirectory() as temp:
            base = Path(temp)
            repo = base / 'source'
            (repo / 'deploy').mkdir(parents=True)
            (repo / 'tools/pilot-telemetry').mkdir(parents=True)
            for name in ['checkin_gate.py', 'checkin-policy.json', 'checkin-shell.sh']:
                shutil.copy2(ROOT / 'deploy' / name, repo / 'deploy' / name)
            shutil.copy2(ROOT / 'tools/pilot-telemetry/build-server.sh', repo / 'tools/pilot-telemetry/build-server.sh')
            (repo / '.gitignore').write_text('node_modules/\npackages/web/.telemetry/\n__pycache__/\n')
            def git(*args):
                return subprocess.check_output(['git', '-C', str(repo), *args], text=True, stderr=subprocess.DEVNULL).strip()
            git('init', '-b', 'release')
            git('config', 'user.name', 'Fixture')
            git('config', 'user.email', 'fixture@example.invalid')
            paths = ['.gitignore', 'deploy/checkin_gate.py', 'deploy/checkin-policy.json',
                     'deploy/checkin-shell.sh', 'tools/pilot-telemetry/build-server.sh']
            git('add', '--', *paths)
            git('commit', '-m', 'fixture source')
            head = git('rev-parse', 'HEAD')
            remote = base / 'remote.git'
            subprocess.run(['git', 'init', '--bare', str(remote)], check=True, capture_output=True)
            git('push', str(remote), 'release')
            review = base / 'review.json'
            gate.review(repo, head, 'Fixture reviewer',
                        [shlex.quote(sys.executable) + ' -c "assert 2 + 2 == 4"'], review, True, True)
            # External fixture launcher changes no committed gate code or production policy.
            launcher = base / 'fixture-gate.py'
            launcher.write_text('import sys\nfrom pathlib import Path\n'
                                'sys.path.insert(0, str(Path(sys.argv.pop(1)).parent))\n'
                                'import checkin_gate as gate\n'
                                'gate.policy = lambda root: {"repository": ' + repr(str(remote)) + '}\n'
                                'original = gate.verify_ref\n'
                                'gate.verify_ref = lambda *a, **kw: original(*a, fixture=True)\n'
                                'gate.main()\n')
            bins = base / 'bin'
            bins.mkdir()
            python = bins / 'python3'
            python.write_text('#!/bin/sh\nexec ' + shlex.quote(sys.executable) + ' -B ' + shlex.quote(str(launcher)) + ' "$@"\n')
            python.chmod(0o755)
            compiler = repo / 'node_modules/.bin/esbuild'
            compiler.parent.mkdir(parents=True)
            compiler.write_text('#!/bin/sh\nmkdir -p packages/web/.telemetry\nprintf "fixture collector\\n" > packages/web/.telemetry/server.cjs\n')
            compiler.chmod(0o755)
            output = base / 'operation.json'
            fixture_env = {key: value for key, value in os.environ.items()
                           if not key.startswith(('GITHUB_', 'RUNNER_'))}
            env = {**fixture_env, 'PATH': str(bins) + os.pathsep + os.environ['PATH'],
                   'HIRAIA_BUILD_ID': 'isolated-telemetry', 'HIRAIA_CHECKIN_REVIEW': str(review),
                   'HIRAIA_RELEASE_REF': 'refs/heads/release', 'HIRAIA_CHECKIN_OUTPUT': str(output)}
            result = subprocess.run(['bash', str(repo / 'tools/pilot-telemetry/build-server.sh')],
                                    env=env, text=True, capture_output=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            receipt = json.loads(output.read_text())
            self.assertEqual(receipt['commit'], head)
            self.assertEqual(receipt['remote']['commit'], head)
            self.assertEqual(receipt['operation'], 'telemetry-build')
            self.assertEqual(receipt['buildId'], 'isolated-telemetry')
            self.assertEqual(receipt['artifacts'][0]['sha256'],
                             gate.digest(repo / 'packages/web/.telemetry/server.cjs')['sha256'])

    def test_python_entrypoints_compile_without_importing_publish_clients(self):
        for path in ['deploy/publish-ota.py', 'deploy/publish-release-assets.py',
                     'packages/mobile/scripts/publish-image-packs.py', 'packages/mobile/scripts/build-apps.py']:
            with self.subTest(path=path):
                compile((ROOT / path).read_bytes(), path, 'exec')

    def test_retired_pilot_uploader_refuses_before_loading_credentials(self):
        import sys
        result = subprocess.run([sys.executable, str(ROOT / 'tools/cdn/upload-pilot-assets.py')],
                                capture_output=True, text=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('Retired one-time pilot migration', result.stderr)


if __name__ == '__main__':
    unittest.main()
