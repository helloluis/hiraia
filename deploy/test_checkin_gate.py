import json
import os
from pathlib import Path
import subprocess
import shlex
import sys
import tempfile
import unittest
from unittest.mock import patch

import checkin_gate as gate


class CheckinGateTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.base = Path(self.temp.name)
        self.repo = self.base / 'work'
        self.remote = self.base / 'remote.git'
        self.repo.mkdir()
        self.cmd('init', '-b', 'release')
        self.cmd('config', 'user.name', 'Fixture')
        self.cmd('config', 'user.email', 'fixture@example.invalid')
        (self.repo / 'source.txt').write_text('original\n')
        self.cmd('add', 'source.txt')
        self.cmd('commit', '-m', 'base')
        self.initial = self.cmd('rev-parse', 'HEAD')
        (self.repo / 'source.txt').write_text('reviewed\n')
        self.cmd('add', 'source.txt')
        self.cmd('commit', '-m', 'reviewed')
        subprocess.run(['git', 'init', '--bare', str(self.remote)], check=True, capture_output=True)
        self.cmd('remote', 'add', 'origin', str(self.remote))
        self.cmd('push', 'origin', 'release')
        self.head = self.cmd('rev-parse', 'HEAD')
        self.evidence = self.base / 'review.json'
        gate.review(self.repo, self.initial, 'Fixture reviewer',
                    [shlex.quote(sys.executable) + ' -c "assert 2 + 2 == 4"'], self.evidence, True, True)
        self.env = patch.dict(os.environ, {'HIRAIA_CHECKIN_REVIEW': str(self.evidence),
                                          'HIRAIA_RELEASE_REF': 'refs/heads/release'})
        self.env.start()
        self.addCleanup(self.env.stop)
        self.policy = patch.object(gate, 'policy', return_value={'repository': str(self.remote)})
        self.policy.start()
        self.addCleanup(self.policy.stop)
        real = gate.verify_ref
        self.refs = patch.object(gate, 'verify_ref', side_effect=lambda *args, **kw: real(*args, fixture=True))
        self.refs.start()
        self.addCleanup(self.refs.stop)

    def cmd(self, *args):
        return subprocess.check_output(['git', '-C', str(self.repo), *args], stderr=subprocess.DEVNULL, text=True).strip()

    def test_clean_pushed_reviewed_source_and_receipt(self):
        proof = gate.verify(self.repo, self.head)
        self.assertEqual(proof['remote']['commit'], self.head)
        dest = self.base / 'receipt.json'
        gate.receipt(self.repo, proof, dest, [gate.artifact(self.repo / 'source.txt')],
                     operation='fixture-build', verification='fixture test passed')
        self.assertEqual(json.loads(dest.read_text())['commit'], self.head)
        with self.assertRaises(FileExistsError):
            gate.receipt(self.repo, proof, dest, [gate.artifact(self.repo / 'source.txt')],
                         operation='fixture-build', verification='passed')

    def test_dirty_tracked_blocks(self):
        (self.repo / 'source.txt').write_text('unreviewed')
        with self.assertRaisesRegex(gate.GateError, 'Dirty'):
            gate.verify(self.repo)

    def test_dirty_untracked_blocks(self):
        (self.repo / 'new.py').write_text('untracked')
        with self.assertRaisesRegex(gate.GateError, 'Dirty'):
            gate.verify(self.repo)

    def test_missing_remote_branch_blocks(self):
        os.environ['HIRAIA_RELEASE_REF'] = 'refs/heads/absent'
        with self.assertRaises(gate.GateError):
            gate.verify(self.repo)

    def test_remote_advanced_or_stale_blocks(self):
        self.cmd('push', 'origin', self.initial + ':refs/heads/stale')
        os.environ['HIRAIA_RELEASE_REF'] = 'refs/heads/stale'
        with self.assertRaisesRegex(gate.GateError, 'mismatch'):
            gate.verify(self.repo)

    def test_annotated_tag_peels_exactly(self):
        self.cmd('tag', '-a', 'retained', '-m', 'fixture')
        self.cmd('push', 'origin', 'refs/tags/retained')
        os.environ['HIRAIA_RELEASE_REF'] = 'refs/tags/retained'
        self.assertEqual(gate.verify(self.repo)['remote']['commit'], self.head)

    def test_wrong_artifact_source_blocks(self):
        with self.assertRaisesRegex(gate.GateError, 'Artifact/build'):
            gate.verify(self.repo, self.initial)

    def test_review_identity_or_failed_tests_blocks(self):
        value = json.loads(self.evidence.read_text())
        value['tests'][0]['exitCode'] = 1
        self.evidence.write_text(json.dumps(value))
        with self.assertRaisesRegex(gate.GateError, 'Tests'):
            gate.verify(self.repo)

    def test_staged_secret_is_never_printed(self):
        (self.repo / 'secret.txt').write_text('ghp_' + 'a' * 40)
        self.cmd('add', 'secret.txt')
        with self.assertRaisesRegex(gate.GateError, 'value withheld'):
            gate.scan(self.repo, self.head, staged=True)

    def test_staged_weights_block(self):
        (self.repo / 'weights.onnx').write_bytes(b'fixture')
        self.cmd('add', 'weights.onnx')
        with self.assertRaisesRegex(gate.GateError, 'Restricted'):
            gate.scan(self.repo, self.head, staged=True)

    def test_failed_test_cannot_create_review(self):
        dest = self.base / 'failed.json'
        with self.assertRaisesRegex(gate.GateError, 'test failed'):
            gate.review(self.repo, self.initial, 'Fixture', [shlex.quote(sys.executable) + ' -c "assert False"'], dest, True, True)
        self.assertFalse(dest.exists())

    def test_review_required(self):
        del os.environ['HIRAIA_CHECKIN_REVIEW']
        with self.assertRaisesRegex(gate.GateError, 'HIRAIA_CHECKIN_REVIEW'):
            gate.verify(self.repo)


if __name__ == '__main__':
    unittest.main()
