"""Only temporary Git repos, bare remotes and synthetic bytes. Never native builds."""
import argparse
import importlib.util
import json
import os
import shlex
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

SCRIPTS = Path(__file__).resolve().parents[1] / 'scripts'
sys.path.insert(0, str(SCRIPTS))
import checkin as desktop
gate = desktop.gate
spec = importlib.util.spec_from_file_location('desktop_publisher', SCRIPTS / 'stage-release.py')
publisher = importlib.util.module_from_spec(spec)
spec.loader.exec_module(publisher)


class DesktopGateTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.base = Path(temporary.name)
        self.root = self.base / 'source'
        self.root.mkdir()
        self.remote = self.base / 'remote.git'
        self.git('init', '-b', 'reviewed')
        self.git('config', 'user.name', 'Synthetic fixture reviewer')
        self.git('config', 'user.email', 'fixture@example.invalid')
        for name in desktop.FIXTURE_PATHS:
            name += '/fixture.txt' if name in ['patches', 'brand'] or name.startswith('packages/') else ''
            file = self.root / name
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text('synthetic source\n')
        self.git('add', '.')
        self.git('commit', '-m', 'historical fixture source')
        self.historical = self.git('rev-parse', 'HEAD')
        self.git('tag', '-a', 'tala-desktop-preview-fixture', '-m', 'local bare fixture only')
        (self.root / 'reviewed.txt').write_text('new tool source, distinct from artifact source\n')
        self.git('add', 'reviewed.txt')
        self.git('commit', '-m', 'current reviewed tool')
        self.head = self.git('rev-parse', 'HEAD')
        subprocess.run(['git', 'init', '--bare', str(self.remote)], check=True, capture_output=True)
        self.git('remote', 'add', 'origin', str(self.remote))
        self.git('push', 'origin', 'reviewed', 'refs/tags/tala-desktop-preview-fixture')
        self.review = self.base / 'review.json'
        gate.review(self.root, self.historical, 'Synthetic fixture reviewer',
                    [shlex.quote(sys.executable) + ' -c "assert 2 + 2 == 4"'], self.review, True, True)
        self.env = patch.dict(os.environ, {'HIRAIA_CHECKIN_REVIEW': str(self.review),
            'HIRAIA_RELEASE_REF': 'refs/heads/reviewed', 'HIRAIA_CHECKIN_OUTPUT': str(self.base / 'evidence')})
        self.env.start()
        self.addCleanup(self.env.stop)
        policy = patch.object(gate, 'policy', return_value={'repository': str(self.remote)})
        policy.start()
        self.addCleanup(policy.stop)
        real_verify_ref = gate.verify_ref
        remote = patch.object(gate, 'verify_ref', side_effect=lambda *a, **kw: real_verify_ref(*a, fixture=True))
        remote.start()
        self.addCleanup(remote.stop)

    def git(self, *args):
        return subprocess.check_output(['git', '-C', str(self.root), *args], stderr=subprocess.DEVNULL, text=True).strip()

    def annotated_review(self, message=None):
        message = message or '\n'.join(['Explicit synthetic review', desktop.BEGIN, self.review.read_text(), desktop.END])
        self.git('tag', '-a', 'review-fixture', '-m', message)
        self.git('push', 'origin', 'refs/tags/review-fixture')
        return 'refs/tags/review-fixture'

    def candidate(self):
        directory = self.base / 'candidate'
        directory.mkdir()
        manifest = dict(schemaVersion=1, sourceCommit=self.historical, release='tala-desktop-preview-fixture',
                        version='0.1.0', electron='45.5.0', hostedOrigin='https://tala.hiraia.org', artifacts=[])
        for platform, arch in sorted(publisher.REQUIRED):
            file = f'Tala-0.1.0-{platform}-{arch}.' + ('exe' if platform == 'win32' else 'dmg')
            data = f'NOT AN INSTALLER: synthetic {platform}/{arch}'.encode()
            (directory / file).write_bytes(data)
            manifest['artifacts'].append(dict(manifest, artifacts=None, platform=platform, arch=arch,
                file=file, bytes=len(data), sha256=publisher.sha(data), sourceDirty=False))
        (directory / 'desktop-release.json').write_text(json.dumps(manifest))
        return directory

    def args(self, command, source):
        return argparse.Namespace(command=command, source=source, root=self.base / 'public',
            receipt=self.base / f'{command}.json', base_url='https://fixture.example.invalid', expected_latest_sha256='absent')

    def test_prepare_rejects_dirty_source_outside_desktop_before_output(self):
        (self.root / 'reviewed.txt').write_text('unreviewed')
        with self.assertRaisesRegex(gate.GateError, 'Dirty'):
            desktop.prepare(self.root, 'build-win32-x64', self.head)
        self.assertFalse((self.base / 'evidence').exists())

    def test_prepare_requires_external_append_only_evidence(self):
        os.environ['HIRAIA_CHECKIN_OUTPUT'] = str(self.root / 'ignored-evidence')
        with self.assertRaisesRegex(gate.GateError, 'outside'):
            desktop.prepare(self.root, 'build-win32-x64', self.head)
        os.environ['HIRAIA_CHECKIN_OUTPUT'] = str(self.base / 'evidence')
        proof = desktop.prepare(self.root, 'build-win32-x64', self.head)
        self.assertEqual(proof['commit'], self.head)
        with self.assertRaisesRegex(gate.GateError, 'already exists'):
            desktop.prepare(self.root, 'build-win32-x64', self.head)

    def test_finish_rechecks_source_and_remote_after_operation(self):
        proof = desktop.prepare(self.root, 'collect', self.head)
        local = self.base / 'synthetic-output'
        local.write_text('fixture only')
        self.git('push', '--force', 'origin', self.historical + ':refs/heads/reviewed')
        with self.assertRaisesRegex(gate.GateError, 'mismatch'):
            gate.receipt(self.root, proof, proof['receiptPath'], [gate.artifact(local)], operation='fixture', verification='fixture')
        self.assertFalse(Path(proof['receiptPath']).exists())

    def test_tag_review_is_exact_remote_annotation_with_explicit_owner_evidence(self):
        ref = self.annotated_review()
        output = self.base / 'ci-review.json'
        proof = desktop.extract_tag_review(self.root, ref, self.head, output)
        self.assertEqual(proof['commit'], self.head)
        self.assertEqual(json.loads(output.read_text()), json.loads(self.review.read_text()))
        self.assertNotIn(b'\r', output.read_bytes(), 'all matrix jobs must hash identical review bytes')
        self.assertEqual(output.read_bytes(), (json.dumps(json.loads(self.review.read_text()), indent=2) + '\n').encode('utf-8'))
        self.assertEqual(proof['remote']['ref'], ref)

    def test_tag_review_rejects_missing_ambiguous_markers_and_lightweight_tags(self):
        ref = self.annotated_review('A tag without any owner review')
        with self.assertRaisesRegex(gate.GateError, 'markers'):
            desktop.extract_tag_review(self.root, ref, self.head, self.base / 'bad.json')
        self.assertFalse((self.base / 'bad.json').exists())
        self.git('tag', 'lightweight')
        with self.assertRaisesRegex(gate.GateError, 'annotated'):
            desktop.extract_tag_review(self.root, 'refs/tags/lightweight', self.head, self.base / 'light.json')
        text = '\n'.join([desktop.BEGIN, '{}', desktop.END, desktop.BEGIN, '{}', desktop.END])
        self.git('tag', '-f', '-a', 'review-fixture', '-m', text)
        self.git('push', '--force', 'origin', ref)
        with self.assertRaisesRegex(gate.GateError, 'markers'):
            desktop.extract_tag_review(self.root, ref, self.head, self.base / 'duplicate.json')

    def test_same_commit_different_local_tag_annotation_rejected(self):
        ref = self.annotated_review()
        self.git('tag', '-f', '-a', 'review-fixture', '-m', 'different annotation, same commit')
        with self.assertRaisesRegex(gate.GateError, 'annotation differs'):
            desktop.extract_tag_review(self.root, ref, self.head, self.base / 'changed.json')

    def test_ci_cannot_invent_missing_rights_review(self):
        value = json.loads(self.review.read_text())
        value['rightsPrivacyReviewed'] = False
        ref = self.annotated_review('\n'.join([desktop.BEGIN, json.dumps(value), desktop.END]))
        with self.assertRaisesRegex(gate.GateError, 'incomplete'):
            desktop.extract_tag_review(self.root, ref, self.head, self.base / 'unapproved.json')

    def test_projection_pins_git_source_and_unchanged_lock(self):
        output = self.base / 'web-fixture'
        before = gate.digest(self.root / 'pnpm-lock.yaml')
        result = desktop.create_fixture_workspace(self.root, output, gate.verify(self.root))
        self.assertEqual(result['sourceCommit'], self.head)
        self.assertEqual(gate.digest(output / 'pnpm-lock.yaml'), before)
        self.assertEqual(gate.digest(self.root / 'pnpm-lock.yaml'), before)
        self.assertFalse((output / 'reviewed.txt').exists(), 'export only the defined fixture scope')
        self.assertEqual(self.git('status', '--porcelain'), '')
        with self.assertRaisesRegex(gate.GateError, 'already exists'):
            desktop.create_fixture_workspace(self.root, output, gate.verify(self.root))
        (output / 'pnpm-lock.yaml').write_text('changed lock')
        with self.assertRaisesRegex(gate.GateError, 'bytes changed'):
            desktop.verify_fixture_workspace(self.root, output)

    def test_projection_rejects_forged_receipt_changed_commit_and_env(self):
        output = self.base / 'web-fixture'
        desktop.create_fixture_workspace(self.root, output, gate.verify(self.root))
        receipt = output / 'tala-fixture-source.json'
        original = json.loads(receipt.read_text())
        data = json.loads(receipt.read_text())
        data['sourceCommit'] = self.historical
        receipt.write_text(json.dumps(data))
        with self.assertRaisesRegex(gate.GateError, 'different source'):
            desktop.verify_fixture_workspace(self.root, output)
        receipt.write_text(json.dumps(original))
        env = output / 'packages/tala-web/.env.local'
        env.write_text('fixture flag only')
        with self.assertRaisesRegex(gate.GateError, 'Environment'):
            desktop.verify_fixture_workspace(self.root, output)
        env.unlink()
        (output / 'pnpm-lock.yaml').write_text('forged source')
        for file in original['files']:
            if file['path'] == 'pnpm-lock.yaml':
                file.update(gate.digest(output / file['path']))
        receipt.write_text(json.dumps(original))
        with self.assertRaisesRegex(gate.GateError, 'differs from Git'):
            desktop.verify_fixture_workspace(self.root, output)

    def test_projection_handles_releases_without_optional_patches_folder(self):
        self.git('rm', 'patches/fixture.txt')
        self.git('commit', '-m', 'fixture tree without optional patches')
        output = self.base / 'no-patches'
        result = desktop.create_fixture_workspace(self.root, output, gate.identity(self.root))
        self.assertEqual(result['sourceCommit'], self.git('rev-parse', 'HEAD'))
        self.assertFalse((output / 'patches').exists())

    def test_stage_binds_new_tool_to_independent_historical_artifact(self):
        source = self.candidate()
        args = self.args('stage', source)
        result = publisher.guarded_operation(self.root, args)
        receipt = json.loads(args.receipt.read_text())
        self.assertEqual(receipt['commit'], self.head)
        self.assertEqual(receipt['verification']['artifactSource']['commit'], self.historical)
        self.assertNotEqual(self.head, self.historical)
        self.assertEqual(result['sourceCommit'], self.historical)
        self.assertEqual(len(receipt['artifacts']), 4)
        self.assertEqual(receipt['verification']['httpsReadbacks'], [])

    def test_historical_ref_mismatch_and_dirty_tool_prevent_destination_write(self):
        source = self.candidate()
        args = self.args('stage', source)
        self.git('tag', '-f', '-a', 'tala-desktop-preview-fixture', '-m', 'changed local fixture source', self.head)
        self.git('push', '--force', 'origin', 'refs/tags/tala-desktop-preview-fixture')
        with self.assertRaisesRegex(gate.GateError, 'mismatch'):
            publisher.guarded_operation(self.root, args)
        self.assertFalse(args.root.exists())
        (self.root / 'untracked-doc.md').write_text('unreviewed doc')
        with self.assertRaisesRegex(gate.GateError, 'Dirty'):
            publisher.guarded_operation(self.root, args)
        self.assertFalse(args.root.exists())

    @unittest.skipUnless(os.name == 'posix', 'Publisher runs on the Linux host and requires POSIX atomic-file modes')
    def test_promotion_receipt_binds_existing_readback_without_duplicate_http(self):
        source = self.candidate()
        staged = publisher.stage(source, self.base / 'public')
        args = self.args('promote', staged)
        observed = []
        def fixture_readback(url, size, digest):
            # Simulated HTTPS transport here; real TLS/readback is covered by
            # test_stage_release.py. No claim that these fake installers shipped.
            observed.append(url)
            local = args.root / url.removeprefix(args.base_url + '/')
            self.assertEqual(gate.digest(local), {'bytes': size, 'sha256': digest})
        with patch.object(publisher, 'verify_https', side_effect=fixture_readback):
            publisher.guarded_operation(self.root, args)
        self.assertEqual(len(observed), 4)
        receipt = json.loads(args.receipt.read_text())
        self.assertEqual([r['url'] for r in receipt['verification']['httpsReadbacks']], observed)
        self.assertEqual(len(receipt['artifacts']), 5)

    def test_remote_changes_during_readback_preserve_previous_pointer(self):
        source = self.candidate()
        staged = publisher.stage(source, self.base / 'public')
        pointer = self.base / 'public/desktop-latest.json'
        previous = b'previous whole-set pointer\n'
        pointer.write_bytes(previous)
        args = self.args('promote', staged)
        args.expected_latest_sha256 = publisher.sha(previous)
        def changed_after_readback(*unused):
            self.git('push', '--force', 'origin', self.historical + ':refs/heads/reviewed')
        with patch.object(publisher, 'verify_https', side_effect=changed_after_readback):
            with self.assertRaisesRegex(gate.GateError, 'mismatch'):
                publisher.guarded_operation(self.root, args)
        self.assertEqual(pointer.read_bytes(), previous)
        self.assertFalse(args.receipt.exists())
        self.assertFalse((args.root / '.promotion-lock').exists())


class ActualSourceProjectionTest(unittest.TestCase):
    def test_current_git_projection_keeps_all_curriculum_bytes_and_lock(self):
        # This is an integrity test, not a build/operation authorization. Test
        # the real committed folder layout as well as the small synthetic repos.
        root = desktop.ROOT
        proof = gate.identity(root)
        with tempfile.TemporaryDirectory(prefix='tala-real-projection-test-') as temporary:
            output = Path(temporary) / 'fixture'
            result = desktop.create_fixture_workspace(root, output, proof)
            self.assertEqual(result['sourceCommit'], proof['commit'])
            packs = list((output / 'packages/tala-server/data/packs').glob('*.json'))
            self.assertGreater(len(packs), 0)
            for file in packs:
                self.assertEqual(json.loads(file.read_bytes())['bytes'], file.stat().st_size)
            self.assertEqual(gate.digest(root / 'pnpm-lock.yaml'), gate.digest(output / 'pnpm-lock.yaml'))
            self.assertTrue((output / 'packages/brand').is_dir())


if __name__ == '__main__':
    unittest.main()
