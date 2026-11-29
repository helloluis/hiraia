#!/usr/bin/env python3
"""Compile against an already installed SDK/Expo, and run JVM boundary controls.

No Gradle install, APK, emulator, signing or production contact. Android Keystore
and WebView instrumentation must still run on an emulator separately.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess

p = argparse.ArgumentParser(description=__doc__)
p.add_argument('--gradle-cache', type=Path, required=True)
p.add_argument('--android-jar', type=Path, required=True)
p.add_argument('--expo-classes', type=Path, required=True)
p.add_argument('--react-classes', type=Path, required=True)
p.add_argument('--output', type=Path, required=True)
a = p.parse_args()
root = Path(__file__).resolve().parents[1]
module = root / 'modules/tala-offline'
out = a.output.resolve(); out.mkdir(parents=True, exist_ok=True)
if out.is_relative_to(root):
    raise RuntimeError('Compile evidence must stay outside the source package')
modules = a.gradle_cache / 'modules-2/files-2.1'


def cached(group, artifact, version):
    files = list((modules / group / artifact / version).glob(f'*/{artifact}-{version}.jar'))
    if len(files) != 1:
        raise RuntimeError(f'Need an existing cached {artifact} {version}')
    return files[0]


stdlib = cached('org.jetbrains.kotlin', 'kotlin-stdlib', '2.1.20')
compiler = [cached('org.jetbrains.kotlin', name, '2.1.20') for name in
            ['kotlin-compiler-embeddable', 'kotlin-stdlib', 'kotlin-script-runtime', 'kotlin-daemon-embeddable']]
compiler += [cached('org.jetbrains.kotlin', 'kotlin-reflect', '1.6.10'),
             cached('org.jetbrains.intellij.deps', 'trove4j', '1.0.20200330'),
             cached('org.jetbrains.kotlinx', 'kotlinx-coroutines-core-jvm', '1.8.0'),
             cached('org.jetbrains', 'annotations', '13.0')]
cmd = ['java', '-cp', os.pathsep.join(map(str, compiler)), 'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler',
       '-no-stdlib', '-no-reflect', '-jvm-target', '17']
sources = sorted((module / 'android/src/main/java').rglob('*.kt'))
instrumentation = sorted((module / 'android/src/androidTest/java').rglob('*.kt'))
androidx = sorted(a.gradle_cache.glob('*/transforms/*/transformed/*-api.jar'))
cp = [stdlib, a.android_jar, a.expo_classes, a.react_classes, *androidx]
for required in cp:
    if not required.exists():
        raise RuntimeError(f'Missing compile input: {required.name}')
run = subprocess.run(cmd + ['-classpath', os.pathsep.join(map(str, cp)), '-d', str(out / 'classes'),
                            *map(str, sources + instrumentation)], capture_output=True, text=True, timeout=90)
(out / 'compile.log').write_text(run.stdout + run.stderr)
if run.returncode:
    raise RuntimeError('Kotlin source/instrumentation compile failed; see compile.log')
policy = module / 'android/src/main/java/org/hiraia/tala/offline/OfflinePolicy.kt'
tests = module / 'test/PolicyChecks.kt'
subprocess.run(cmd + ['-classpath', str(stdlib), '-d', str(out / 'policy'), str(policy), str(tests)], check=True, timeout=60)
test = subprocess.check_output(['java', '-cp', os.pathsep.join(map(str, [out / 'policy', stdlib])),
                                'org.hiraia.tala.offline.PolicyChecksKt'], text=True, timeout=30)
(out / 'policy.log').write_text(test)
digest = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()
report = {'kind': 'Kotlin compile and JVM controls; no Android execution', 'kotlin': '2.1.20',
          'compiled': [str(f.relative_to(root)) for f in sources + instrumentation],
          'sourceHashes': {str(f.relative_to(root)): digest(f) for f in sources + instrumentation + [tests]},
          'androidJarSha256': digest(a.android_jar), 'policyResult': test.strip(),
          'limitations': ['No APK', 'No Gradle dependency resolution', 'No Keystore or WebView execution',
                          'Existing read-only Expo/React compile classes; candidate must use its own locked build']}
(out / 'report.json').write_text(json.dumps(report, indent=2) + '\n')
print(test.strip())
print(f'Compiled {len(sources)} runtime files and {len(instrumentation)} instrumentation source; no APK')
