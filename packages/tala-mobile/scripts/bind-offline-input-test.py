#!/usr/bin/env python3
"""Prepare/verify disposable test reader bytes from the reviewed APK. No build or run.
The release owner runs this only after source review and fresh common-gate verify.
"""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import zipfile

ROOT = Path(__file__).resolve().parents[3]
BINDING = {'sourceCommit': 'e3efe2a83811587a3c2941f274b34c23c4b6cacd', 'apkSha256': '05b2447a79a959b1022d1fa02b6e29374cc039473c9af4619a79ecb73fa27b11', 'apkBytes': 23232971, 'assets': [{'path': 'assets/tala-offline/app.css', 'bytes': 75229, 'sha256': 'c4c6b2ed75841b1b5c8ecb26b3a5517e3ebdb41832691b9219e49cc23bc437b8'}, {'path': 'assets/tala-offline/app.js', 'bytes': 627753, 'sha256': '666271995de1811407c3dab182dfd9d40ba3f1f91ca3a79149f6dfcbd266f654'}, {'path': 'assets/tala-offline/contracts.cjs', 'bytes': 69352, 'sha256': '7236e394150fe718ba106ecd5609d511c605433e3164393c9da8f2430c1942d8'}, {'path': 'assets/tala-offline/fraunces-semibold.woff2', 'bytes': 31216, 'sha256': 'ce173132ce695b30fcaef1f225aff52b0663dabacd0fe914504c37bf221fd2a1'}, {'path': 'assets/tala-offline/index.html', 'bytes': 317, 'sha256': 'fc3d3e00d761ceb63b1be6c72bc169272249d04e282a5dab17932822e4afd361'}, {'path': 'assets/tala-offline/tala-slide-sans-bold.woff2', 'bytes': 23428, 'sha256': 'c15445eacd39c43ad4d852c76df25ddd2b290f2e23b1895fb00401623fa4adc6'}, {'path': 'assets/tala-offline/tala-slide-sans-regular.woff2', 'bytes': 22672, 'sha256': 'a00c5e33459642754287bc506488518515d420bc86aa93d856ca692d075ed74c'}, {'path': 'assets/tala-offline/tala-slide-serif-bold.woff2', 'bytes': 14572, 'sha256': '67a4545fce15d6306af77c4dd20ab6ce8e1e3823a7c065b9b74bb94b4ffe819a'}]}
MODULE = ROOT / 'packages/tala-mobile/modules/tala-offline'
TEST_ASSETS = MODULE / 'android/src/androidTest/assets'
PRIOR_TEST_BUILD = {'commit': '475f6763d7e1cb367c057357b2115baff2a7214f', 'bytes': 86228008,
                   'sha256': '1163dc88d1dac8fc32e98bb61b9861fc38e44aae8bf001f98ef25ba764719dd0'}
HOST_ONLY = {'packages/tala-mobile/scripts/bind-offline-input-test.py',
             'packages/tala-mobile/scripts/run-offline-input-test.py',
             'packages/tala-mobile/scripts/test_offline_input_driver.py',
             'docs/tala/desktop/ANDROID-REAL-INPUT-TEST.md'}
ALLOWED = {
    'packages/tala-mobile/modules/tala-offline/.gitignore',
    'packages/tala-mobile/modules/tala-offline/android/src/androidTest/java/org/hiraia/tala/offline/OfflineMaterialWalk.kt',
    'packages/tala-mobile/modules/tala-offline/android/src/androidTest/java/org/hiraia/tala/offline/OfflineRealInput.kt',
    'packages/tala-mobile/scripts/bind-offline-input-test.py',
    'packages/tala-mobile/scripts/run-offline-input-test.py',
    'packages/tala-mobile/scripts/test_offline_input_driver.py',
    'docs/tala/desktop/ANDROID-REAL-INPUT-TEST.md',
}

def sha(data):
    return hashlib.sha256(data).hexdigest()

def git(*args):
    return subprocess.check_output(['git', '-C', str(ROOT), *args])

def source_binding():
    if git('status', '--porcelain', '--untracked-files=all').strip():
        raise ValueError('Reviewed clean test source required')
    flags = git('ls-files', '-v').decode().splitlines()
    if any(line.startswith('S ') or line[:1].islower() for line in flags):
        raise ValueError('Full visible source required')
    subprocess.run(['git', '-C', str(ROOT), 'merge-base', '--is-ancestor', BINDING['sourceCommit'], 'HEAD'], check=True)
    changed = set(git('diff', '--name-only', BINDING['sourceCommit'], 'HEAD').decode().splitlines())
    if not changed <= ALLOWED:
        raise ValueError('Unexpected runtime/source change: ' + repr(sorted(changed - ALLOWED)))
    # Reader JavaScript comes from the signed APK. Android runtime Kotlin and
    # its compile manifests must remain byte-identical to that build's source.
    prefix = 'packages/tala-mobile/modules/tala-offline/'
    names = git('ls-tree', '-r', '--name-only', BINDING['sourceCommit'], '--',
                prefix + 'android/src/main', prefix + 'android/build.gradle',
                prefix + 'package.json', prefix + 'expo-module.config.json').decode().splitlines()
    records = []
    for name in names:
        expected = git('show', BINDING['sourceCommit'] + ':' + name)
        actual = (ROOT / name).read_bytes()
        if actual != expected:
            raise ValueError('Runtime differs from built source: ' + name)
        records.append({'path': name, 'bytes': len(actual), 'sha256': sha(actual)})
    if not records:
        raise ValueError('Missing runtime sources')
    return {'testCommit': git('rev-parse', 'HEAD').decode().strip(), 'runtimeSources': records}

def read_reader(apk):
    data = apk.read_bytes()
    if len(data) != BINDING['apkBytes'] or sha(data) != BINDING['apkSha256']:
        raise ValueError('Wrong signed validation APK')
    with zipfile.ZipFile(apk) as archive:
        names = archive.namelist()
        if len(names) != len(set(names)) or archive.testzip():
            raise ValueError('Invalid APK ZIP')
        expected = {row['path'] for row in BINDING['assets']}
        if {n for n in names if n.startswith('assets/tala-offline/') and not n.endswith('/')} != expected:
            raise ValueError('Unexpected reader asset set')
        result = {}
        for row in BINDING['assets']:
            body = archive.read(row['path'])
            if len(body) != row['bytes'] or sha(body) != row['sha256']:
                raise ValueError('Wrong packaged reader bytes')
            result[row['path'].removeprefix('assets/')] = body
        return result

def put_exact(path, data):
    for parent in [path, *path.parents]:
        if parent == ROOT:
            break
        if parent.is_symlink():
            raise ValueError('Refuse symlink in test asset path')
    if path.exists():
        if path.read_bytes() != data:
            raise ValueError('Existing test asset differs; inspect it before retrying')
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open('xb') as stream:
        stream.write(data)
    if path.read_bytes() != data:
        raise ValueError('Test asset readback failed')

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('operation', choices=['prepare', 'verify-test-apk'])
    parser.add_argument('--apk', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--test-apk-build-commit', help='Reuse only the exact reviewed prior test APK after a host-only change')
    args = parser.parse_args()
    out = args.output.resolve()
    if out == ROOT or ROOT in out.parents or out.exists():
        raise ValueError('Use new external evidence output')
    report = {'kind': 'Disposable module binding; no signed-app acceptance', **source_binding(), 'binding': BINDING}
    if args.test_apk_build_commit:
        if args.operation != 'verify-test-apk' or args.test_apk_build_commit != PRIOR_TEST_BUILD['commit']:
            raise ValueError('Only the reviewed prior test build may be reused')
        subprocess.run(['git', '-C', str(ROOT), 'merge-base', '--is-ancestor', args.test_apk_build_commit, 'HEAD'], check=True)
        delta = set(git('diff', '--name-only', args.test_apk_build_commit, 'HEAD').decode().splitlines())
        if not delta <= HOST_ONLY:
            raise ValueError('APK reuse requires a host-only delta')
        data = args.apk.read_bytes()
        if len(data) != PRIOR_TEST_BUILD['bytes'] or sha(data) != PRIOR_TEST_BUILD['sha256']:
            raise ValueError('Reused test APK differs from the actual reviewed build')
    report['testApkBuildCommit'] = args.test_apk_build_commit or report['testCommit']
    if args.operation == 'prepare':
        for name, data in read_reader(args.apk).items():
            put_exact(TEST_ASSETS / name, data)
        put_exact(TEST_ASSETS / 'offline-runtime-binding.json', (json.dumps(BINDING, indent=2) + '\n').encode())
        report['preparedReaderFiles'] = len(BINDING['assets'])
    else:
        with zipfile.ZipFile(args.apk) as archive:
            if archive.testzip():
                raise ValueError('Test APK ZIP CRC failure')
            actual = json.loads(archive.read('assets/offline-runtime-binding.json'))
            if actual != BINDING:
                raise ValueError('Test APK binding differs')
            expected = {row['path'] for row in BINDING['assets']}
            names = archive.namelist()
            if len(names) != len(set(names)) or {n for n in names if n.startswith('assets/tala-offline/') and not n.endswith('/')} != expected:
                raise ValueError('Test APK reader asset set differs')
            for row in BINDING['assets']:
                data = archive.read(row['path'])
                if sha(data) != row['sha256'] or len(data) != row['bytes']:
                    raise ValueError('Test APK reader was rebuilt or changed')
            report['nativeAbis'] = sorted({n.split('/')[1] for n in names if n.startswith('lib/') and n.endswith('.so')})
        report['testApk'] = {'bytes': args.apk.stat().st_size, 'sha256': sha(args.apk.read_bytes())}
        report['limits'] = 'Identity and existing-debug-certificate verification require the release owner SDK checks before installation.'
    out.parent.mkdir(parents=True, exist_ok=True)
    with out.open('x') as stream:
        json.dump(report, stream, indent=2); stream.write('\n')
    print(json.dumps({'operation': args.operation, 'verifiedReaderFiles': 8, 'output': str(out)}))

if __name__ == '__main__':
    main()
