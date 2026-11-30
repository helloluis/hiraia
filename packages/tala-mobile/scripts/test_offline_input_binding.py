"""Binding fixtures: temporary Git/ZIP data only; no APK build or device action."""
import copy
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import warnings
import zipfile


def module(name):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).with_name(name + '.py'))
    value = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(value)
    return value


class BindingControls(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='tala-binding-fixture-')
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name) / 'source'
        self.root.mkdir()
        self.b = module('bind-offline-input-test')
        self.b.ROOT = self.root
        self.b.MODULE = self.root / self.b.PREFIX
        self.b.TEST_ASSETS = self.b.MODULE / 'android/src/androidTest/assets'
        self.git('init', '-q')
        self.git('config', 'user.name', 'Synthetic binding fixture')
        self.git('config', 'user.email', 'fixture@example.invalid')
        self.git('config', 'core.hooksPath', '/dev/null')
        self.write('.gitignore', 'ignored.tmp\n')
        for name in self.b.RUNTIME_PATHS:
            self.write(self.b.PREFIX + name, 'synthetic runtime: ' + name)
        self.commit()
        self.b.RUNTIME = self.git('rev-parse', 'HEAD')
        self.b.TEST_BASE = self.b.RUNTIME
        self.write('docs/tala/desktop/ANDROID-REAL-INPUT-TEST.md', 'synthetic final test source')
        self.commit()
        # Small test ZIP members use the same fixed eight names. They are never
        # mistaken for the signed reader; its real full readback is separate.
        self.assets = {row['path']: ('synthetic ' + row['path']).encode() for row in self.b.READER['assets']}
        self.b.READER = copy.deepcopy(self.b.READER)
        self.b.READER['assets'] = [{'path': name, 'bytes': len(data), 'sha256': self.b.sha(data)}
                                   for name, data in self.assets.items()]

    def git(self, *args):
        return subprocess.check_output(['git', '-C', str(self.root), *args], stderr=subprocess.PIPE).decode().strip()

    def write(self, name, text):
        p = self.root / name
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text)
        return p

    def commit(self):
        self.git('add', '.')  # Only the disposable synthetic fixture repository.
        self.git('commit', '-qm', 'synthetic fixture checkpoint')

    def binding(self):
        return self.b.packaged_binding(self.b.source_binding())

    def archive(self, binding=None, assets=None, extra=()):
        p = Path(self.temp.name) / 'synthetic-test.zip'
        with zipfile.ZipFile(p, 'w') as out, warnings.catch_warnings():
            warnings.simplefilter('ignore', UserWarning)
            if binding is not None:
                out.writestr('assets/offline-runtime-binding.json', json.dumps(binding))
            for name, data in (self.assets if assets is None else assets).items():
                out.writestr(name, data)
            for name, data in extra:
                out.writestr(name, data)
        return p

    def test_complete_runtime_reader_and_final_test_are_separate(self):
        source = self.b.source_binding()
        self.assertEqual(len(source['runtimeSources']), 11)
        value = self.b.packaged_binding(source)
        self.assertEqual(value['runtimeSourceCommit'], self.b.RUNTIME)
        self.assertEqual(value['reader']['sourceCommit'], 'e3efe2a83811587a3c2941f274b34c23c4b6cacd')
        self.assertEqual(value['testSourceCommit'], self.git('rev-parse', 'HEAD'))
        self.assertNotEqual(value['testSourceCommit'], value['runtimeSourceCommit'])
        self.assertEqual(value['testSourceTree'], self.git('rev-parse', 'HEAD^{tree}'))

    def test_committed_runtime_drift_or_addition_refuses(self):
        p = self.write(self.b.PREFIX + self.b.RUNTIME_PATHS[0], 'changed build config')
        self.commit()
        with self.assertRaisesRegex(ValueError, 'Unexpected binding/source change'):
            self.b.source_binding()
        self.git('revert', '--no-edit', 'HEAD')
        self.write(self.b.PREFIX + 'android/src/main/java/Unreviewed.kt', 'new runtime')
        self.commit()
        with self.assertRaises(ValueError):
            self.b.source_binding()

    def test_ignored_runtime_addition_is_not_hidden_from_file_set(self):
        self.write(self.b.PREFIX + 'android/src/main/assets/tala-offline/ignored.tmp', 'unexpected generated reader')
        self.assertFalse(self.git('status', '--porcelain'))
        with self.assertRaisesRegex(ValueError, 'filesystem set differs'):
            self.b.source_binding()

    def test_missing_runtime_and_symlink_refuse(self):
        p = self.root / (self.b.PREFIX + self.b.RUNTIME_PATHS[0])
        original = p.read_bytes()
        p.unlink()
        with self.assertRaises(ValueError):
            self.b.source_binding()
        p.write_bytes(original)
        added = self.root / (self.b.PREFIX + 'android/src/main/ignored.tmp')
        added.symlink_to(p)
        with self.assertRaisesRegex(ValueError, 'Symlink'):
            self.b.source_binding()

    def test_hidden_index_flags_refuse(self):
        name = self.b.PREFIX + self.b.RUNTIME_PATHS[0]
        self.git('update-index', '--skip-worktree', name)
        with self.assertRaisesRegex(ValueError, 'Full visible source'):
            self.b.source_binding()

    def test_reader_full_zip_hash_and_members_are_checked(self):
        p = self.archive()
        self.b.READER.update(apkSha256=self.b.sha(p.read_bytes()), apkBytes=p.stat().st_size)
        self.assertEqual(len(self.b.read_reader(p)), 8)
        p.write_bytes(p.read_bytes() + b'drift')
        with self.assertRaisesRegex(ValueError, 'Wrong signed validation APK'):
            self.b.read_reader(p)

    def test_new_test_zip_binding_and_all_eight_bytes(self):
        expected = self.binding()
        p = self.archive(expected)
        result = self.b.verify_test_apk(p, expected)
        self.assertEqual(result['testApk']['sha256'], self.b.sha(p.read_bytes()))

    def swap_after_read(self, path, replacement):
        original = Path.read_bytes
        calls = []
        def read(target):
            data = original(target)
            if target == path:
                calls.append(target)
                target.write_bytes(replacement)
            return data
        return patch.object(Path, 'read_bytes', read), calls

    def test_wrong_captured_zip_cannot_be_replaced_with_valid_binding(self):
        expected = self.binding()
        good = self.archive(expected).read_bytes()
        wrong = copy.deepcopy(expected); wrong['runtimeSourceCommit'] = '0' * 40
        p = self.archive(wrong)
        swap, calls = self.swap_after_read(p, good)
        with swap, self.assertRaisesRegex(ValueError, 'binding differs'):
            self.b.verify_test_apk(p, expected)
        self.assertEqual(calls, [p])
        self.assertEqual(p.read_bytes(), good)  # The later path really was valid.

    def test_valid_captured_zip_returns_its_hash_despite_later_path_change(self):
        expected = self.binding()
        wrong = copy.deepcopy(expected); wrong['testSourceCommit'] = '0' * 40
        later = self.archive(wrong).read_bytes()
        p = self.archive(expected); captured = p.read_bytes()
        swap, calls = self.swap_after_read(p, later)
        with swap:
            result = self.b.verify_test_apk(p, expected)
        self.assertEqual(result['testApk'], {'bytes': len(captured), 'sha256': self.b.sha(captured)})
        self.assertEqual(calls, [p])
        self.assertEqual(p.read_bytes(), later)

    def test_signed_reader_checks_the_same_captured_snapshot(self):
        p = self.archive(); captured = p.read_bytes()
        self.b.READER.update(apkSha256=self.b.sha(captured), apkBytes=len(captured))
        later = self.archive(extra=[('assets/tala-offline/unapproved.js', b'extra')]).read_bytes()
        p.write_bytes(captured)
        swap, calls = self.swap_after_read(p, later)
        with swap:
            result = self.b.read_reader(p)
        self.assertEqual(result, {name.removeprefix('assets/'): data for name, data in self.assets.items()})
        self.assertEqual(calls, [p])
        self.assertEqual(p.read_bytes(), later)

    def test_metadata_cannot_relabel_runtime_reader_or_test_source(self):
        expected = self.binding()
        variants = []
        for key in ('runtimeSourceCommit', 'testSourceCommit', 'testSourceTree'):
            value = copy.deepcopy(expected); value[key] = '0' * 40; variants.append(value)
        value = copy.deepcopy(expected); value['reader']['apkSha256'] = '0' * 64; variants.append(value)
        value = copy.deepcopy(expected); value['runtimeSources'][0]['sha256'] = '0' * 64; variants.append(value)
        for value in variants:
            with self.assertRaisesRegex(ValueError, 'binding differs'):
                self.b.verify_test_apk(self.archive(value), expected)

    def test_extra_duplicate_missing_and_corrupt_assets_refuse(self):
        expected = self.binding(); first = next(iter(self.assets))
        for extra in [[('assets/tala-offline/new.js', b'new')], [(first, self.assets[first])]]:
            with self.assertRaises(ValueError):
                self.b.verify_test_apk(self.archive(expected, extra=extra), expected)
        for data in [None, b'0' * len(self.assets[first]), self.assets[first][:-1]]:
            assets = self.assets.copy()
            if data is None: del assets[first]
            else: assets[first] = data
            with self.assertRaises(ValueError):
                self.b.verify_test_apk(self.archive(expected, assets), expected)

    def test_both_historical_apks_refuse_before_zip_read(self):
        expected = self.binding(); p = self.archive(expected)
        for old in ('1163dc88d1dac8fc32e98bb61b9861fc38e44aae8bf001f98ef25ba764719dd0',
                    '7c788da66977436545593924c446cdb7d9143bbd8eb55d5898603d0262c2cfb5'):
            with self.subTest(old=old), patch.object(self.b, 'sha', return_value=old), \
                    patch.object(zipfile, 'ZipFile', side_effect=AssertionError('historical bytes must refuse before ZIP parse')):
                with self.assertRaisesRegex(ValueError, 'Historical 1163/7c788'):
                    self.b.verify_test_apk(p, expected)

    def test_reuse_option_refuses_before_source_or_apk_read_and_output(self):
        p = Path(self.temp.name) / 'not-read.apk'
        out = Path(self.temp.name) / 'must-not-exist.json'
        with patch.object(sys, 'argv', ['binder', 'verify-test-apk', '--apk', str(p), '--output', str(out),
                                      '--test-apk-build-commit', '475f6763d7e1cb367c057357b2115baff2a7214f']), \
                patch.object(self.b, 'source_binding', side_effect=AssertionError('must refuse before source/APK use')):
            with self.assertRaisesRegex(ValueError, 'no prior APK reuse'):
                self.b.main()
        self.assertFalse(out.exists())

    def test_obsolete_runtime_or_previous_final_source_metadata_refuses(self):
        expected = self.binding()
        for field, stale in (
                ('runtimeSourceCommit', 'a74b15dc307b531f5798c1f11c80528d8b122609'),
                ('runtimeSourceCommit', 'e3efe2a83811587a3c2941f274b34c23c4b6cacd'),
                ('testSourceCommit', '5b06659a05caa0d7b67c382e3f2820bb74a11bee'),
                ('testSourceTree', '55ba2b569d2242a6982281cd38653198918ea92e')):
            value = copy.deepcopy(expected); value[field] = stale
            with self.subTest(field=field, stale=stale), self.assertRaisesRegex(ValueError, 'binding differs'):
                self.b.verify_test_apk(self.archive(value), expected)

    def test_runtime_byte_and_file_set_guards_are_independent_of_delta_allowlist(self):
        self.write(self.b.PREFIX + self.b.RUNTIME_PATHS[0], 'mixed runtime bytes at reviewed test base')
        self.commit(); self.b.TEST_BASE = self.git('rev-parse', 'HEAD')
        with self.assertRaisesRegex(ValueError, 'Runtime differs from reviewed source'):
            self.b.source_binding()
        self.write(self.b.PREFIX + 'android/src/main/java/Extra.kt', 'unlisted runtime')
        self.commit(); self.b.RUNTIME = self.b.TEST_BASE = self.git('rev-parse', 'HEAD')
        with self.assertRaisesRegex(ValueError, 'Runtime file set differs'):
            self.b.source_binding()

    def test_prior_test_base_and_unreviewed_instrumentation_edits_refuse(self):
        final = self.git('rev-parse', 'HEAD')
        self.b.TEST_BASE = final
        self.git('checkout', '-q', self.b.RUNTIME)
        with self.assertRaises(subprocess.CalledProcessError):
            self.b.source_binding()
        self.git('checkout', '-q', final)
        self.write(self.b.PREFIX + 'android/src/androidTest/java/org/hiraia/tala/offline/OfflineInstrumentation.kt',
                   'outside the six-path binding scope')
        self.commit()
        with self.assertRaisesRegex(ValueError, 'Unexpected binding/source change'):
            self.b.source_binding()

    def test_final_test_source_change_invalidates_prepared_metadata(self):
        prepared = self.binding(); p = self.archive(prepared)
        self.write('docs/tala/desktop/ANDROID-REAL-INPUT-TEST.md', 'later reviewed source still needs new binding')
        self.commit()
        with self.assertRaisesRegex(ValueError, 'binding differs'):
            self.b.verify_test_apk(p, self.binding())

    def test_exact_test_manifest_is_allowed_but_prior_allowlist_refuses_it(self):
        name = self.b.PREFIX + 'android/src/androidTest/AndroidManifest.xml'
        self.write(name, '<manifest><application theme="existing-no-action-bar-parent" /></manifest>')
        self.commit()
        self.binding()
        with patch.object(self.b, 'ALLOWED', self.b.ALLOWED - {name}):
            with self.assertRaisesRegex(ValueError, 'Unexpected binding/source change'):
                self.b.source_binding()

    def test_reviewed_real_input_helper_is_allowed_but_other_helpers_are_not(self):
        directory = self.b.PREFIX + 'android/src/androidTest/java/org/hiraia/tala/offline/'
        name = directory + 'OfflineRealInput.kt'
        self.write(name, 'reviewed horizontal strip gesture')
        self.commit()
        self.binding()
        with patch.object(self.b, 'ALLOWED', self.b.ALLOWED - {name}):
            with self.assertRaisesRegex(ValueError, 'Unexpected binding/source change'):
                self.b.source_binding()
        self.write(directory + 'AnotherInput.kt', 'other helper')
        self.commit()
        with self.assertRaisesRegex(ValueError, 'Unexpected binding/source change'):
            self.b.source_binding()

    def test_no_resource_or_other_test_addition_is_allowed(self):
        for suffix in ('res/values/styles.xml', 'java/org/hiraia/tala/offline/Extra.kt'):
            name = self.b.PREFIX + 'android/src/androidTest/' + suffix
            self.write(name, 'unreviewed addition')
            self.commit()
            with self.subTest(path=name), self.assertRaisesRegex(ValueError, 'Unexpected binding/source change'):
                self.b.source_binding()
            self.git('reset', '--hard', 'HEAD~1')  # This disposable fixture repository only.

    def test_previous_walk6_and_walk7_source_metadata_cannot_bind_new_source(self):
        expected = self.binding()
        for commit, tree in (
                ('d6cfe5f619a9f4e8a8fc026b238cd43cac92713c', '1753f0d3b5821c60692cc50a603d57e393f009a4'),
                ('58af6c2d571b0830dd700730918bb727e6bb3545', 'e620707f05aa7874a782242dbf6ffc9c1dc0877b')):
            old = copy.deepcopy(expected)
            old.update(testSourceCommit=commit, testSourceTree=tree)
            with self.subTest(source=commit), self.assertRaisesRegex(ValueError, 'binding differs'):
                self.b.verify_test_apk(self.archive(old), expected)

    def test_host_receipt_and_native_identity_reject_mixed_sources(self):
        d = module('run-offline-input-test')
        expected = self.binding()
        value = {'binding': expected, 'testCommit': expected['testSourceCommit'], 'testTree': expected['testSourceTree'],
                 'testApkBuildCommit': expected['testSourceCommit'], 'testApk': {'bytes': 123, 'sha256': 'a' * 64}}
        d.verify_binding_receipt(value, expected)
        for key in ('testCommit', 'testTree', 'testApkBuildCommit'):
            changed = copy.deepcopy(value); changed[key] = '0' * 40
            with self.assertRaises(ValueError): d.verify_binding_receipt(changed, expected)
        for old_hash in self.b.OLD_TEST_APKS:
            old = copy.deepcopy(value); old['testApk']['sha256'] = old_hash
            with self.assertRaises(ValueError): d.verify_binding_receipt(old, expected)
        identity = {'runtimeSourceCommit': d.RUNTIME, 'readerSourceCommit': d.READER_SOURCE,
                    'readerApkSha256': d.APK, 'testSourceCommit': expected['testSourceCommit']}
        self.assertTrue(d.provenance_matches(identity, expected['testSourceCommit']))
        for key in identity:
            changed = {**identity, key: '0' * len(identity[key])}
            self.assertFalse(d.provenance_matches(changed, expected['testSourceCommit']))
            driver = d.Driver.__new__(d.Driver)
            driver.test_source_commit = expected['testSourceCommit']; driver.seen = set()
            with self.assertRaisesRegex(ValueError, 'different runtime'):
                driver.export({**changed, 'id': '11111111-1111-4111-8111-111111111111'})


if __name__ == '__main__':
    unittest.main()
