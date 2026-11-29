#!/usr/bin/env python3
"""Release-owner-only disposable emulator walk. Never installs, builds or signs.

Uses Instrumentation for reader input and the SDK's UiAutomator hierarchy plus
real `input` events for DocumentsUI. No activity-result injection or file-save stub.
"""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import time
import uuid
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[3]
PACKAGE = 'org.hiraia.tala.offline.test'
RUNTIME = 'e70c6a91bee54e7f42e95fc685c5743947fc7201'
OLD_TEST_APKS = frozenset({
    '1163dc88d1dac8fc32e98bb61b9861fc38e44aae8bf001f98ef25ba764719dd0',
    '7c788da66977436545593924c446cdb7d9143bbd8eb55d5898603d0262c2cfb5',
})
READER_SOURCE = 'e3efe2a83811587a3c2941f274b34c23c4b6cacd'
APK = '05b2447a79a959b1022d1fa02b6e29374cc039473c9af4619a79ecb73fa27b11'
METHOD = 'DocumentsUI via UiAutomator; real input; adb pull SHA-256'


def provenance_matches(value, test_source):
    return (value.get('runtimeSourceCommit') == RUNTIME and value.get('readerSourceCommit') == READER_SOURCE
            and value.get('readerApkSha256') == APK and value.get('testSourceCommit') == test_source)


def verify_binding_receipt(value, expected):
    if (value.get('binding') != expected or value.get('testCommit') != expected['testSourceCommit']
            or value.get('testTree') != expected['testSourceTree']
            or value.get('testApkBuildCommit') != expected['testSourceCommit']):
        raise ValueError('Use the new exact runtime/reader/final-test binding receipt')
    apk = value.get('testApk')
    if (not isinstance(apk, dict) or set(apk) != {'bytes', 'sha256'} or type(apk['bytes']) is not int
            or apk['bytes'] <= 0 or not isinstance(apk['sha256'], str)
            or not re.fullmatch(r'[0-9a-f]{64}', apk['sha256'])
            or apk['sha256'] in OLD_TEST_APKS):
        raise ValueError('A newly built and verified test APK is required')


def instrumentation_args(phase):
    if phase not in ('save', 'cold'):
        raise ValueError('Unknown disposable phase')
    return ['am', 'instrument', '-w', '-r', '-e', 'walkPhase', phase,
            PACKAGE + '/org.hiraia.tala.offline.OfflineInstrumentation']


def native_report(text):
    prefix = 'INSTRUMENTATION_RESULT: stream='
    if text.count(prefix) != 1:
        raise ValueError('Missing or repeated raw native report')
    body = text.split(prefix, 1)[1].lstrip()
    try:
        report, end = json.JSONDecoder().raw_decode(body)
    except json.JSONDecodeError as error:
        raise ValueError('Malformed native report; raw log retained') from error
    if not isinstance(report, dict) or not isinstance(report.get('passed'), bool):
        raise ValueError('Invalid native report; raw log retained')
    tail = body[end:].strip()
    if not re.fullmatch(r'INSTRUMENTATION_CODE: -?[0-9]+', tail):
        raise ValueError('Incomplete or ambiguous native completion; raw log retained')
    return report, int(tail.rsplit(':', 1)[1])


def live_window_sections(window):
    # The dedicated AVD's full dump has explicit top-level sections. LAST ANR
    # may contain an old focus/window dump; it is never current blocker evidence.
    headers = list(re.finditer(r'^WINDOW MANAGER [^\r\n]+ \(dumpsys window ([a-z]+)\)[ \t]*\r?$',
                               window, re.MULTILINE))
    sections = {'displays': [], 'windows': []}
    for index, header in enumerate(headers):
        if header[1] in sections:
            end = headers[index + 1].start() if index + 1 < len(headers) else len(window)
            sections[header[1]].append(window[header.end():end])
    if any(len(parts) != 1 for parts in sections.values()):
        raise ValueError('Cannot verify live window sections')
    return sections['displays'][0], sections['windows'][0]


def focused_package(window, policy):
    if re.search(r'\b(?:mShowingLockscreen|mKeyguardShowing|isStatusBarKeyguard|showing|showingAndNotOccluded)=true\b', policy):
        raise ValueError('Keyguard blocks test input')
    displays, windows = live_window_sections(window)
    live_focus = re.findall(r'^\s*m(?:CurrentFocus|FocusedWindow)=(.*)$', displays, re.MULTILINE)
    live_windows = re.findall(r'^\s*Window #[0-9]+ (Window\{[^\r\n]*\})', windows, re.MULTILINE)
    if any('Application Not Responding:' in title for title in live_focus + live_windows):
        raise ValueError('Blocking ANR window')
    focus = re.findall(r'^\s*mCurrentFocus=(.*)$', displays, re.MULTILINE)
    if not focus or focus == ['null']:
        return None  # Activity transition; the caller enforces its short deadline.
    if len(focus) != 1:
        raise ValueError('Ambiguous focused window')
    match = re.search(r'\s([a-zA-Z0-9_.]+)/[a-zA-Z0-9_.$]+(?:\s|\})', focus[0])
    if not match:
        raise ValueError('Focused window has no verified package')
    return match.group(1)


def own_launch_splash(window):
    # Optional evidence for the one launch grace, never a substitute for the
    # current-focus/positive-blocker checks. Historical sections are excluded.
    displays, windows = live_window_sections(window)
    apps = re.findall(r'^\s*mFocusedApp\s*=\s*(.*)$', displays, re.MULTILINE)
    component = PACKAGE + '/org.hiraia.tala.offline.OfflineActivity'
    if len(apps) != 1 or not re.fullmatch(r'ActivityRecord\{[^{}\r\n]*\}', apps[0]):
        return False
    if re.findall(r'[a-zA-Z0-9_.]+/[a-zA-Z0-9_.$]+', apps[0]) != [component]:
        return False
    splash = re.findall(r'^\s*Window #[0-9]+ Window\{[^{}\r\n]*\sSplash Screen '
                        + re.escape(PACKAGE) + r'\}:?[ \t]*$', windows, re.MULTILINE)
    return len(splash) == 1


class FocusWindow:
    """Only observed transient states receive time; no input is synthesized."""
    def __init__(self, launch_at=None):
        self.reader_seen = False
        self.missing_since = None
        self.home_since = None
        self.launch_at = launch_at
        self.launch_grace_used = False

    def observe(self, package, home, now, *, own_splash=False):
        launch = package is None and own_splash and not self.reader_seen and self.launch_at is not None
        if launch:
            self.launch_grace_used = True
        if self.launch_grace_used and not self.reader_seen and now - self.launch_at >= 30:
            raise ValueError('Owned splash launch did not reach the reader within 30 seconds')
        if launch:
            self.missing_since = None
        elif package is None:
            if self.missing_since is None:
                self.missing_since = now
            if now - self.missing_since >= 3:
                raise ValueError('Focused window remained unavailable for 3 seconds')
        else:
            self.missing_since = None
        if package == PACKAGE:
            self.reader_seen = True
            self.home_since = None
        elif package == home and self.reader_seen:
            if self.home_since is None:
                self.home_since = now
        elif package is not None:
            self.home_since = None
        if self.home_since is not None and now - self.home_since >= 10:
            raise ValueError('Launcher returned but instrumentation did not finish within 10 seconds')


def digest(path):
    body = path.read_bytes()
    return {'bytes': len(body), 'sha256': hashlib.sha256(body).hexdigest()}


class Driver:
    def __init__(self, serial, output, test_source_commit):
        if not re.fullmatch(r'emulator-[0-9]{4,6}', serial):
            raise ValueError('Explicit emulator serial required')
        self.adb = shutil.which('adb')
        if not self.adb:
            raise ValueError('Use the existing authorized SDK adb')
        self.test_source_commit = test_source_commit
        self.serial = serial
        self.output = output
        self.sequence = 0
        self.exports = []
        self.seen = set()
        self.xml_path = '/sdcard/tala-offline-uiautomator-' + uuid.uuid4().hex + '.xml'
        self.focus_sequence = 0
        self.home_package = None
        self.focus_log_state = object()
        self.focus_log_at = 0

    def command(self, *args, check=True, data=None, timeout=20):
        return subprocess.run([self.adb, '-s', self.serial, *args], input=data,
                              capture_output=True, check=check, timeout=timeout)

    def shell(self, *args, check=True, data=None, timeout=20):
        # adb shell constructs a remote shell command. Quote each argument once.
        return self.command('shell', shlex.join(args), check=check, data=data, timeout=timeout)

    def text(self, *args):
        return self.shell(*args).stdout.decode().strip()

    def private(self, name):
        if not re.fullmatch(r'offline-native-export(?:-request|-[0-9a-f-]{36})\.json', name):
            raise ValueError('Unexpected test control filename')
        result = self.shell('run-as', PACKAGE, 'cat', 'files/' + name, check=False)
        if result.returncode:
            return None
        try:
            return json.loads(result.stdout)
        except json.JSONDecodeError:
            return None  # bounded read of a marker being completed, never a replay

    def hierarchy(self):
        self.shell('uiautomator', 'dump', '--compressed', self.xml_path, timeout=25)
        body = self.shell('cat', self.xml_path).stdout
        if len(body) > 1_000_000 or b'<!DOCTYPE' in body:
            raise ValueError('Invalid UiAutomator hierarchy')
        self.sequence += 1
        (self.output / f'window-{self.sequence:03}.xml').write_bytes(body)
        return ET.fromstring(body)

    @staticmethod
    def center(node):
        match = re.fullmatch(r'\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]', node.get('bounds', ''))
        if not match or node.get('enabled') != 'true':
            raise ValueError('Unavailable system control')
        left, top, right, bottom = map(int, match.groups())
        if right <= left or bottom <= top:
            raise ValueError('Empty system control bounds')
        return (left + right) // 2, (top + bottom) // 2

    def tap(self, node):
        if node.get('clickable') != 'true':
            raise ValueError('System control is not clickable')
        x, y = self.center(node)
        self.shell('input', 'tap', str(x), str(y))

    @staticmethod
    def one(tree, predicate):
        nodes = [node for node in tree.iter('node') if predicate(node)]
        if len(nodes) != 1:
            raise ValueError(f'Expected one system control, found {len(nodes)}')
        return nodes[0]

    @staticmethod
    def documents(tree):
        return any(node.get('package', '').endswith('.documentsui') for node in tree.iter('node'))

    def wait_documents(self):
        for _ in range(10):
            tree = self.hierarchy()
            if self.documents(tree):
                return tree
            time.sleep(0.2)
        raise ValueError('ACTION_CREATE_DOCUMENT did not open DocumentsUI')

    def screenshot(self, name):
        (self.output / name).write_bytes(self.command('exec-out', 'screencap', '-p').stdout)

    def network_state(self):
        state = {
            'airplaneMode': self.text('settings', 'get', 'global', 'airplane_mode_on'),
            'wifi': self.text('settings', 'get', 'global', 'wifi_on'),
            'mobileData': self.text('settings', 'get', 'global', 'mobile_data')}
        if state != {'airplaneMode': '1', 'wifi': '0', 'mobileData': '0'}:
            raise ValueError('Offline device state not verified')
        return state

    def focus(self, phase, *, reader_seen=False, document_pending=False, force=False):
        # Observation only. Instrumentation launches its own non-exported Activity;
        # a launcher is therefore normal before it appears. This host monitor is
        # not atomic with Kotlin input: Android's UID input guard remains final.
        window = self.text('dumpsys', 'window')
        policy = self.text('dumpsys', 'window', 'policy')
        self.own_splash = False
        def retain(state, required=False):
            now = time.monotonic()
            with (self.output / 'focus-observations.jsonl').open('a') as observations:
                observations.write(json.dumps({'atMonotonic': now, 'phase': phase, 'focus': state,
                                               'readerSeen': reader_seen, 'documentPending': document_pending,
                                               'ownLaunchSplash': self.own_splash}) + '\n')
            signature = (state, self.own_splash)
            if not force and not required and signature == self.focus_log_state and now - self.focus_log_at < 15:
                return None
            self.focus_log_state, self.focus_log_at = signature, now
            self.focus_sequence += 1
            stem = f'focus-{self.focus_sequence:03}-{phase}'
            (self.output / (stem + '-windows.txt')).write_text(window + '\n')
            (self.output / (stem + '-policy.txt')).write_text(policy + '\n')
            return stem
        if self.home_package is None:
            home = self.text('cmd', 'package', 'resolve-activity', '--brief', '-a',
                             'android.intent.action.MAIN', '-c', 'android.intent.category.HOME')
            matches = re.findall(r'^([a-zA-Z0-9_.]+)/[a-zA-Z0-9_.$]+$', home, re.MULTILINE)
            if len(matches) != 1:
                raise ValueError('Cannot verify this emulator launcher')
            self.home_package = matches[0]
        try:
            package = focused_package(window, policy)
            self.own_splash = package is None and own_launch_splash(window)
            allowed = package is None or package in (PACKAGE, self.home_package)
            if document_pending and package and package.endswith('.documentsui'):
                allowed = True
            if not allowed:
                raise ValueError('Foreign window blocks test input: ' + package)
            retain(package)
            return package
        except ValueError:
            stem = retain('refused', required=True)
            self.screenshot(stem + '-refused.png')
            raise

    def export(self, request):
        ident = request.get('id', '')
        if not re.fullmatch(r'[0-9a-f-]{36}', ident) or ident in self.seen:
            raise ValueError('Uncertain or repeated export request; inspect before retry')
        if not provenance_matches(request, self.test_source_commit):
            raise ValueError('Export from a different runtime')
        name = request.get('filename', '')
        if not re.fullmatch('tala-module-' + re.escape(ident) + r'\.(pdf|pptx)', name):
            raise ValueError('Unexpected export filename')
        if not re.fullmatch(r'[0-9a-f]{64}', request.get('sha256', '')) or not 0 < request.get('bytes', 0) < 1_000_000:
            raise ValueError('Bounded synthetic export required')
        self.seen.add(ident)
        destination = '/sdcard/Download/' + name
        if self.shell('test', '-e', destination, check=False).returncode == 0:
            raise ValueError('Refuse to overwrite an existing exported document')
        tree = self.wait_documents()
        activity = self.text('dumpsys', 'activity', 'activities')
        if 'android.intent.action.CREATE_DOCUMENT' not in activity:
            raise ValueError('Actual CREATE_DOCUMENT intent was not observed')
        # Use the system root selector; do not assume the current folder or
        # inject a content URI. Unsupported UI is a failure with its XML retained.
        roots = self.one(tree, lambda node: node.get('content-desc') in
                         ('Show roots', 'Open navigation drawer') and node.get('clickable') == 'true')
        self.tap(roots)
        tree = self.hierarchy()
        parents = {child: parent for parent in tree.iter() for child in parent}
        download = self.one(tree, lambda node: node.get('text') == 'Downloads')
        while download.get('clickable') != 'true' and download in parents:
            download = parents[download]
        self.tap(download)
        tree = self.hierarchy()
        if not any(node.get('text') == 'Downloads' for node in tree.iter('node')):
            raise ValueError('Downloads destination was not observed')
        filename = self.one(tree, lambda node: node.get('class') == 'android.widget.EditText')
        self.tap(filename)
        self.shell('input', 'keycombination', 'KEYCODE_CTRL_LEFT', 'KEYCODE_A')
        self.shell('input', 'text', name)
        tree = self.hierarchy()
        self.one(tree, lambda node: node.get('class') == 'android.widget.EditText' and node.get('text') == name)
        save = self.one(tree, lambda node: node.get('text', '').lower() == 'save' and
                        node.get('clickable') == 'true' and node.get('enabled') == 'true')
        self.screenshot(ident + '-chooser.png')
        self.tap(save)  # Exactly one Save; never retry a potentially completed write.
        local = self.output / name
        for _ in range(100):
            stat = self.shell('stat', '-c', '%s', destination, check=False)
            if stat.returncode == 0 and stat.stdout.decode().strip() == str(request['bytes']):
                self.command('pull', destination, str(local))
                break
            time.sleep(0.2)
        if not local.exists() or digest(local) != {k: request[k] for k in ('bytes', 'sha256')}:
            raise ValueError('Written document does not match the original synthetic asset')
        tree = self.hierarchy()
        if self.documents(tree):
            raise ValueError('Chooser did not return to the reader')
        proof = {'id': ident, 'verified': True, 'method': METHOD, **digest(local), 'filename': name}
        self.exports.append(proof)
        ack = 'files/offline-native-export-' + ident + '.json'
        temporary = ack + '.tmp'
        # Control acknowledgement only, after independently reading actual bytes.
        # It is not an activity result and cannot make a failed app write pass.
        self.shell('run-as', PACKAGE, 'sh', '-c', 'test ! -e ' + shlex.quote(ack) +
                   ' && test ! -e ' + shlex.quote(temporary) + ' && cat > ' + shlex.quote(temporary) +
                   ' && mv ' + shlex.quote(temporary) + ' ' + shlex.quote(ack), data=json.dumps(proof).encode())
        self.screenshot(ident + '-reader.png')

    def phase(self, phase):
        log = self.output / (phase + '.txt')
        preparation = FocusWindow()
        while True:
            focus = self.focus(phase + '-preparation')
            try:
                preparation.observe(focus, self.home_package, time.monotonic())
            except ValueError:
                try: self.focus(phase + '-preparation-timeout', force=True)
                except ValueError: pass
                self.screenshot(phase + '-preparation-timeout.png'); raise
            if focus is not None:
                break
            time.sleep(0.2)
        command = [self.adb, '-s', self.serial, 'shell', shlex.join(instrumentation_args(phase))]
        with log.open('xb') as stream:
            launched = time.monotonic()
            process = subprocess.Popen(command, stdout=stream, stderr=subprocess.STDOUT)
            deadline = launched + 480
            (self.output / (phase + '-timing.json')).write_text(json.dumps({
                'instrumentationLaunchMonotonic': launched, 'ownedSplashDeadlineMonotonic': launched + 30,
                'phaseDeadlineMonotonic': deadline}) + '\n')
            monitor = FocusWindow(launch_at=launched)
            try:
                while process.poll() is None:
                    if time.monotonic() > deadline:
                        raise TimeoutError('Disposable phase wall-time limit')
                    request = self.private('offline-native-export-request.json')
                    try:
                        focus = self.focus(phase, reader_seen=monitor.reader_seen,
                                           document_pending=bool(request and request.get('id') not in self.seen))
                        monitor.observe(focus, self.home_package, time.monotonic(),
                                        own_splash=getattr(self, 'own_splash', False))
                    except ValueError:
                        if process.poll() is not None:
                            break  # Normal completion may already have returned to Home.
                        try: self.focus(phase + '-refusal', force=True)
                        except ValueError: pass
                        raise
                    # Home/null are wait-only transitions, even with a pending
                    # marker. Only the reader or its allowed DocumentsUI may
                    # dispatch an export; retain the marker until then.
                    export_focus = focus == PACKAGE or bool(focus and focus.endswith('.documentsui'))
                    if export_focus and request and request['id'] not in self.seen:
                        if phase != 'cold':
                            raise ValueError('Unexpected export outside cold verification')
                        self.export(request)
                    time.sleep(0.2)
                if process.returncode:
                    raise ValueError('adb instrumentation command failed')
            except BaseException:
                self.screenshot(phase + '-failure.png')
                process.terminate()
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    process.kill(); process.wait(timeout=5)
                self.shell('am', 'force-stop', PACKAGE)  # Own disposable package only.
                stream.flush()
                try:
                    native, _ = native_report(log.read_text())
                    (self.output / (phase + '.json')).write_text(json.dumps(native, indent=2) + '\n')
                except ValueError:
                    pass  # Raw stream is retained even if the phase was interrupted.
                raise
        text = log.read_text()
        report, code = native_report(text)
        (self.output / (phase + '.json')).write_text(json.dumps(report, indent=2) + '\n')
        try:
            self.focus(phase + '-completion', force=True)
        except ValueError:
            if report.get('passed') and provenance_matches(report, self.test_source_commit) and code == -1:
                raise
        if not report.get('passed') or not provenance_matches(report, self.test_source_commit) or code != -1:
            raise ValueError('Native phase failed; inspect the retained report')
        return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--serial', required=True)
    parser.add_argument('--binding-receipt', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    output = args.output.resolve()
    if output == ROOT or ROOT in output.parents or output.exists():
        raise ValueError('New external evidence directory required')
    binding = json.loads(args.binding_receipt.read_text())
    binder_spec = importlib.util.spec_from_file_location('tala_input_binder', Path(__file__).with_name('bind-offline-input-test.py'))
    binder = importlib.util.module_from_spec(binder_spec); binder_spec.loader.exec_module(binder)
    verify_binding_receipt(binding, binder.packaged_binding(binder.source_binding()))
    gate_path = ROOT / 'deploy/checkin_gate.py'
    if digest(gate_path)['sha256'] != 'eddf0a48f15dc02507e1a6d7a1d914f5d0b0bdd0321db0ca991b017c7ebda285':
        raise ValueError('Common source gate differs')
    spec = importlib.util.spec_from_file_location('tala_offline_test_gate', gate_path)
    gate = importlib.util.module_from_spec(spec); spec.loader.exec_module(gate)
    preflight = gate.verify(ROOT, expected_commit=binding['testCommit'])
    output.mkdir(mode=0o700, parents=True)
    gate.write_json(output / 'source-preflight.json', preflight)
    driver = Driver(args.serial, output, binding['testCommit'])
    report = {'kind': 'disposable module evidence, not signed-candidate acceptance',
              'testCommit': binding['testCommit'], 'hostDriverCommit': binding['testCommit'],
              'testApkBuildCommit': binding['testApkBuildCommit'], 'testSourceTree': binding['testTree'],
              'testApk': binding['testApk'], 'runtimeSourceCommit': RUNTIME,
              'readerSourceCommit': READER_SOURCE, 'readerApkSha256': APK,
              'exports': driver.exports, 'passed': False}
    try:
        if driver.text('getprop', 'ro.kernel.qemu') != '1':
            raise ValueError('Not an emulator')
        if not driver.text('getprop', 'persist.sys.locale').lower().startswith('en'):
            raise ValueError('Use the dedicated English-locale Tala AVD')
        packages = set(driver.text('pm', 'list', 'packages', '-3').splitlines())
        if packages != {'package:' + PACKAGE}:
            raise ValueError('Use a dedicated AVD containing only the disposable test package')
        installed = driver.text('pm', 'path', PACKAGE).splitlines()
        if len(installed) != 1 or not installed[0].startswith('package:/'):
            raise ValueError('Expected one disposable test APK')
        installed_apk = output / 'installed-test.apk'
        driver.command('pull', installed[0].removeprefix('package:'), str(installed_apk))
        if digest(installed_apk) != binding['testApk']:
            raise ValueError('Installed test APK differs from reviewed binding')
        for prior in ['files/offline-native-export-request.json', 'files/offline-native-export-request.tmp',
                      'no_backup/offline-synthetic-save-receipt.json']:
            if driver.shell('run-as', PACKAGE, 'test', '-e', prior, check=False).returncode == 0:
                raise ValueError('Prior test state exists; inspect it before choosing a fresh disposable install')
        report['platform'] = {name: driver.text('getprop', prop) for name, prop in {
            'model': 'ro.product.model', 'api': 'ro.build.version.sdk', 'abis': 'ro.product.cpu.abilist',
            'nativeBridge': 'ro.dalvik.vm.native.bridge'}.items()}
        report['testNativeAbis'] = binding.get('nativeAbis', [])
        # This new AVD contains no candidate/teacher data. Leave it offline after
        # the test; no implicit restore or app-data deletion is performed.
        driver.shell('cmd', 'connectivity', 'airplane-mode', 'enable')
        driver.shell('svc', 'wifi', 'disable'); driver.shell('svc', 'data', 'disable')
        report['networkBeforeSave'] = driver.network_state()
        saved = driver.phase('save')
        driver.shell('am', 'force-stop', PACKAGE)
        report['networkBeforeCold'] = driver.network_state()
        cold = driver.phase('cold')
        if cold['pid'] == saved['pid'] or cold.get('requestCounts') or len(driver.exports) != 6:
            raise ValueError('Cold-process/network/export proof incomplete')
        report.update(passed=True, savePid=saved['pid'], coldPid=cold['pid'], presentation=cold['presentation'])
    except BaseException as error:
        report['failure'] = {'type': type(error).__name__, 'message': str(error)[:400]}
        raise
    finally:
        (output / 'report.json').write_text(json.dumps(report, indent=2) + '\n')
    gate.receipt(ROOT, preflight, output / 'source-receipt.json',
                 [gate.artifact(output / 'report.json'), *(gate.artifact(output / row['filename']) for row in driver.exports)],
                 operation='test-tala-offline-disposable-module-real-input',
                 verification={'passed': True, 'scope': report['kind'], 'signedCandidateAcceptance': False})


if __name__ == '__main__':
    main()
