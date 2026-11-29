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


def window_dump(display='', windows='', history='<no ANR has occurred since boot>'):
    # Section names/entry shapes observed by 12af on the dedicated API 36 AVD
    # (403c3cd0). Contents are synthetic; no live Android execution here.
    return ('WINDOW MANAGER LAST ANR (dumpsys window lastanr)\n' + history + '\n'
            'WINDOW MANAGER POLICY (dumpsys window policy)\n'
            'WINDOW MANAGER DISPLAY CONTENTS (dumpsys window displays)\n' + display + '\n'
            'WINDOW MANAGER WINDOWS (dumpsys window windows)\n' + windows + '\n'
            'WINDOW MANAGER TRACE (dumpsys window trace)\n')


def focus(package):
    return window_dump('  mCurrentFocus=Window{abc u0 ' + package + '/.ReaderActivity}')


class RecordedDriver(Driver):
    def __init__(self, output):
        self.output = output
        self.adb = 'fake-adb'
        self.serial = 'emulator-5584'
        self.seen = set()
        self.focus_sequence = 0
        self.home_package = None
        self.focus_log_state = object()
        self.focus_log_at = 0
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
        for window, policy in [(window_dump('mCurrentFocus=Window{abc u0 Application Not Responding: com.android.systemui}'), ''),
                               (focus('com.android.launcher3'), 'mKeyguardShowing=true')]:
            self.driver.window, self.driver.policy = window, policy
            with patch.object(subprocess, 'Popen', side_effect=AssertionError('must not execute')):
                with self.assertRaises(ValueError):
                    self.driver.phase('save')
        self.assertEqual(len(self.driver.captures), 2)
        self.assertFalse((self.output / 'save.txt').exists())

    def test_foreign_window_is_refused_immediately(self):
        for package in ('com.android.systemui', 'com.other.app'):
            self.driver.window = focus(package)
            with self.assertRaisesRegex(ValueError, 'Foreign window'):
                self.driver.focus('cold', reader_seen=True)

    def test_documents_ui_is_allowed_only_for_pending_export(self):
        self.driver.window = focus('com.google.android.documentsui')
        with self.assertRaises(ValueError):
            self.driver.focus('cold', reader_seen=True)
        self.assertEqual(self.driver.focus('cold', reader_seen=True, document_pending=True), 'com.google.android.documentsui')

    def test_null_then_reader_is_transitional_and_recovers(self):
        monitor = MODULE['FocusWindow']()
        for window in (window_dump('mCurrentFocus=null'), window_dump()):
            self.driver.window = window
            self.assertIsNone(self.driver.focus('save'))
        monitor.observe(None, 'home', 0); monitor.observe(None, 'home', 2.9)
        monitor.observe(PACKAGE, 'home', 2.99)
        self.assertTrue(monitor.reader_seen); self.assertIsNone(monitor.missing_since)

    def test_positive_blocker_during_missing_focus_grace_refuses_immediately(self):
        self.driver.window = window_dump()
        self.assertIsNone(self.driver.focus('save'))
        self.driver.window = window_dump(windows='  Window #0 Window{abc u0 Application Not Responding: com.android.systemui}:')
        with self.assertRaisesRegex(ValueError, 'ANR'):
            self.driver.focus('save')
        self.driver.window = window_dump(); self.driver.policy = 'mKeyguardShowing=true'
        with self.assertRaisesRegex(ValueError, 'Keyguard'):
            self.driver.focus('save')

    def test_last_anr_history_does_not_override_current_valid_focus(self):
        history = ('mCurrentFocus=Window{old u0 Application Not Responding: com.android.systemui}\n'
                   '  Window #0 Window{old u0 Application Not Responding: com.android.systemui}:')
        self.driver.window = window_dump('mCurrentFocus=Window{now u0 com.android.launcher3/.Launcher}',
                                         history=history)
        self.assertEqual(self.driver.focus('preparation'), 'com.android.launcher3')

    def test_current_anr_entries_refuse_even_with_null_focus(self):
        for display, windows in [
                ('mCurrentFocus=null', '  Window #1 Window{now u0 Application Not Responding: com.android.systemui}:'),
                ('mCurrentFocus=null\n  mFocusedWindow=Window{now u0 Application Not Responding: com.android.systemui}', ''),
                ('', '  Window #0 Window{now u0 Application Not Responding: com.android.systemui}:')]:
            self.driver.window = window_dump(display, windows)
            with self.assertRaisesRegex(ValueError, 'ANR'):
                self.driver.focus('save')

    def test_unrecognized_or_duplicate_live_sections_refuse(self):
        for window in ('', 'mCurrentFocus=null', focus(PACKAGE) + focus(PACKAGE)):
            self.driver.window = window
            with self.assertRaisesRegex(ValueError, 'live window sections'):
                self.driver.focus('save')

    def test_malformed_and_ambiguous_focus_never_receive_transition_grace(self):
        for window in ('mCurrentFocus=unparseable', 'mCurrentFocus=null\nmCurrentFocus=null'):
            self.driver.window = window_dump(window)
            with self.assertRaises(ValueError):
                self.driver.focus('save')

    def test_persistent_null_focus_refuses_within_three_seconds(self):
        monitor = MODULE['FocusWindow'](); monitor.observe(None, 'home', 0)
        with self.assertRaisesRegex(ValueError, '3 seconds'):
            monitor.observe(None, 'home', 3)

    def test_launcher_after_reader_can_wait_for_completion_within_bound(self):
        monitor = MODULE['FocusWindow'](); monitor.observe(PACKAGE, 'home', 0)
        monitor.observe('home', 'home', 1); monitor.observe('home', 'home', 10.9)
        # If the actual process exits here, phase() parses its native report.
        self.assertEqual(monitor.home_since, 1)

    def test_actual_phase_allows_home_while_process_finishes_then_parses_pass(self):
        report = {'passed': True, 'sourceCommit': MODULE['RUNTIME']}
        def popen(command, stdout, **kwargs):
            stdout.write(stream(report).encode()); stdout.flush()
            polls = iter([None, None, 0])
            return type('Process', (), {'returncode': 0, 'poll': lambda self: next(polls)})()
        self.driver.home_package = 'home'
        with patch.object(subprocess, 'Popen', popen), patch.object(MODULE['time'], 'sleep'), \
             patch.object(self.driver, 'private', return_value=None), \
             patch.object(self.driver, 'focus', side_effect=['home', PACKAGE, 'home', 'home']):
            self.assertEqual(self.driver.phase('save'), report)

    def test_launcher_after_reader_refuses_beyond_completion_bound(self):
        monitor = MODULE['FocusWindow'](); monitor.observe(PACKAGE, 'home', 0)
        monitor.observe('home', 'home', 1)
        with self.assertRaisesRegex(ValueError, '10 seconds'):
            monitor.observe('home', 'home', 11)

    def test_actual_phase_home_and_null_with_pending_export_dispatch_no_input(self):
        report = {'passed': True, 'sourceCommit': MODULE['RUNTIME']}
        request = {'id': '12345678-1234-1234-1234-123456789abc'}
        def popen(command, stdout, **kwargs):
            stdout.write(stream(report).encode()); stdout.flush()
            polls = iter([None, None, None, 0])
            return type('Process', (), {'returncode': 0, 'poll': lambda self: next(polls)})()
        self.driver.home_package = 'home'
        with patch.object(subprocess, 'Popen', popen), patch.object(MODULE['time'], 'sleep'), \
             patch.object(self.driver, 'private', side_effect=[None, request, request]), \
             patch.object(self.driver, 'focus', side_effect=['home', PACKAGE, 'home', None, 'home']), \
             patch.object(self.driver, 'export') as export, patch.object(self.driver, 'shell') as shell:
            self.assertEqual(self.driver.phase('cold'), report)
        export.assert_not_called(); shell.assert_not_called()
        self.assertEqual(self.driver.seen, set())  # Pending marker was not consumed/acknowledged.

    def test_actual_phase_services_pending_export_only_after_reader_or_documents_returns(self):
        report = {'passed': True, 'sourceCommit': MODULE['RUNTIME']}
        request = {'id': '12345678-1234-1234-1234-123456789abc'}
        for destination in (PACKAGE, 'com.google.android.documentsui'):
            with self.subTest(destination=destination), tempfile.TemporaryDirectory() as folder:
                driver = RecordedDriver(Path(folder)); driver.home_package = 'home'
                def popen(command, stdout, **kwargs):
                    stdout.write(stream(report).encode()); stdout.flush()
                    polls = iter([None, None, None, None, 0])
                    return type('Process', (), {'returncode': 0, 'poll': lambda self: next(polls)})()
                with patch.object(subprocess, 'Popen', popen), patch.object(MODULE['time'], 'sleep'), \
                     patch.object(driver, 'private', side_effect=[None, request, request, request]), \
                     patch.object(driver, 'focus', side_effect=['home', PACKAGE, 'home', None, destination, 'home']), \
                     patch.object(driver, 'export') as export:
                    self.assertEqual(driver.phase('cold'), report)
                export.assert_called_once_with(request)

    def test_focus_dumps_are_retained_on_change_and_sparse_sample_not_each_poll(self):
        with patch.object(MODULE['time'], 'monotonic', side_effect=[1, 2, 17, 18]):
            self.driver.focus('save'); self.driver.focus('save'); self.driver.focus('save')
            self.driver.window = focus(PACKAGE); self.driver.focus('save')
        self.assertEqual(len(list(self.output.glob('*-windows.txt'))), 3)


if __name__ == '__main__':
    unittest.main(verbosity=2)
