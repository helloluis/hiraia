"""Host-only driver controls. Fake adb/process output; no Android execution."""
import json
from pathlib import Path
import runpy
import subprocess
import tempfile
import unittest
from unittest.mock import patch

MODULE = runpy.run_path(str(Path(__file__).with_name('run-offline-input-test.py')), run_name='driver_fixture')
Driver = MODULE['Driver']
PACKAGE = MODULE['PACKAGE']


def stream(report, code=None):
    if code is None:
        code = -1 if report['passed'] else 0
    return 'INSTRUMENTATION_RESULT: stream=' + json.dumps(report, indent=2) + '\n\nINSTRUMENTATION_CODE: ' + str(code) + '\n'


def focus(package):
    return '  mCurrentFocus=Window{abc u0 ' + package + '/.ReaderActivity}\n'


class RecordedDriver(Driver):
    def __init__(self, output):
        self.output = output
        self.adb = 'fake-adb'
        self.serial = 'emulator-5584'
        self.seen = set()
        self.focus_sequence = 0
        self.home_package = None
        self.window = focus('com.android.launcher3')
        self.policy = 'mKeyguardShowing=false\n'
        self.captures = []

    def text(self, *args):
        if args == ('dumpsys', 'window'):
            return self.window
        if args == ('dumpsys', 'window', 'policy'):
            return self.policy
        if args[:3] == ('cmd', 'package', 'resolve-activity'):
            return 'com.android.launcher3/.Launcher'
        raise AssertionError(args)

    def screenshot(self, name):
        self.captures.append(name)


class DriverContract(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='tala-input-control-')
        self.addCleanup(self.temp.cleanup)
        self.output = Path(self.temp.name)
        self.driver = RecordedDriver(self.output)

    def execute(self, body):
        def popen(command, stdout, **kwargs):
            self.command = command
            stdout.write(body.encode()); stdout.flush()
            return type('FinishedProcess', (), {'returncode': 0, 'poll': lambda self: 0})()
        with patch.object(subprocess, 'Popen', popen):
            return self.driver.phase('save')

    def test_actual_command_requests_raw_output_and_pass_report_is_retained(self):
        report = {'passed': True, 'sourceCommit': MODULE['RUNTIME'], 'results': []}
        self.assertEqual(self.execute(stream(report)), report)
        self.assertIn('am instrument -w -r -e walkPhase save', self.command[-1])
        self.assertEqual(json.loads((self.output / 'save.json').read_text()), report)

    def test_native_failure_is_retained_and_refused_as_native_failure(self):
        report = {'passed': False, 'sourceCommit': MODULE['RUNTIME'], 'error': 'owned input refused'}
        with self.assertRaisesRegex(ValueError, 'Native phase failed'):
            self.execute(stream(report))
        self.assertEqual(json.loads((self.output / 'save.json').read_text()), report)

    def test_wrong_source_and_failed_completion_code_cannot_pass(self):
        report = {'passed': True, 'sourceCommit': MODULE['RUNTIME']}
        with self.assertRaisesRegex(ValueError, 'Native phase failed'):
            self.execute(stream(report, 0))
        self.assertEqual(json.loads((self.output / 'save.json').read_text()), report)

    def test_wrong_runtime_is_retained_and_refused(self):
        report = {'passed': True, 'sourceCommit': '0' * 40}
        with self.assertRaisesRegex(ValueError, 'Native phase failed'):
            self.execute(stream(report))
        self.assertEqual(json.loads((self.output / 'save.json').read_text()), report)

    def test_malformed_raw_report_retains_log(self):
        body = 'INSTRUMENTATION_RESULT: stream={bad\nINSTRUMENTATION_CODE: -1\n'
        with self.assertRaisesRegex(ValueError, 'Malformed native report'):
            self.execute(body)
        self.assertEqual((self.output / 'save.txt').read_text(), body)
        self.assertFalse((self.output / 'save.json').exists())

    def test_unprefixed_or_ambiguous_output_cannot_be_invented_as_success(self):
        parse = MODULE['native_report']
        report = {'passed': True, 'sourceCommit': MODULE['RUNTIME']}
        for body in (json.dumps(report), stream(report) * 2, stream(report) + 'untrusted trailing data'):
            with self.assertRaises(ValueError):
                parse(body)

    def test_launcher_before_phase_then_reader_focus_are_allowed(self):
        self.assertEqual(self.driver.focus('preparation'), 'com.android.launcher3')
        self.driver.window = focus(PACKAGE)
        self.assertEqual(self.driver.focus('save', reader_seen=True), PACKAGE)

    def test_anr_and_keyguard_refuse_before_instrumentation(self):
        for window, policy in [('mCurrentFocus=Window{abc Application Not Responding: com.android.systemui}', ''),
                               (focus('com.android.launcher3'), 'mKeyguardShowing=true')]:
            self.driver.window, self.driver.policy = window, policy
            with patch.object(subprocess, 'Popen', side_effect=AssertionError('must not execute')):
                with self.assertRaises(ValueError):
                    self.driver.phase('save')
        self.assertEqual(len(self.driver.captures), 2)
        self.assertFalse((self.output / 'save.txt').exists())

    def test_foreign_window_and_launcher_after_reader_are_refused(self):
        for package in ('com.android.launcher3', 'com.android.systemui', 'com.other.app'):
            self.driver.window = focus(package)
            with self.assertRaisesRegex(ValueError, 'Foreign window'):
                self.driver.focus('cold', reader_seen=True)

    def test_documents_ui_is_allowed_only_for_pending_export(self):
        self.driver.window = focus('com.google.android.documentsui')
        with self.assertRaises(ValueError):
            self.driver.focus('cold', reader_seen=True)
        self.assertEqual(self.driver.focus('cold', reader_seen=True, document_pending=True), 'com.google.android.documentsui')


if __name__ == '__main__':
    unittest.main(verbosity=2)
