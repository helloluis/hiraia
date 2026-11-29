"""Exercise real entrypoint rejection before any deployment command, in isolation."""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest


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
                           'deploy/crm/install.sh', 'deploy/vps-monitor/install.sh']:
                with self.subTest(script=script):
                    result = subprocess.run(['bash', str(repo / script)], env=env, text=True, capture_output=True)
                    self.assertNotEqual(result.returncode, 0)
                    self.assertIn('Dirty release tree', result.stderr)
                    self.assertFalse(marker.exists())
                    self.assertFalse((base / 'receipt.json').exists())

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
