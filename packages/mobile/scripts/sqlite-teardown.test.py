#!/usr/bin/env python3
"""Execute the installed SQLite cache/OnDestroy Kotlin with a fake close boundary.

Uses the Kotlin compiler already resolved by Android Gradle, or KOTLINC. Override
SQLITE_MODULE_SOURCE for a negative control against the original dependency.
This verifies ownership/exception behavior; native reload QA must also verify FDs.
"""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

mobile = Path(__file__).resolve().parents[1]
source = Path(os.environ.get('SQLITE_MODULE_SOURCE', str(mobile / 'node_modules/expo-sqlite/android/src/main/java/expo/modules/sqlite/SQLiteModule.kt'))).read_text()


def block(marker):
    start = source.index(marker)
    opening = source.index('{', start)
    depth = 1
    end = opening + 1
    while depth:
        depth += (source[end] == '{') - (source[end] == '}')
        end += 1
    return source[start:end], source[opening + 1:end - 1]


method, _ = block('private fun removeAllCachedDatabases()')
_, destroy = block('OnDestroy {')
test = '''
class NativeDatabase(val fail: Boolean = false) { var attempts = 0; var closed = false }
class Context {
  val cachedDatabases = mutableListOf<NativeDatabase>()
  fun closeDatabase(db: NativeDatabase) {
    db.attempts++
    if (db.fail) error("injected close failure")
    db.closed = true
  }
  @Synchronized
  METHOD
  fun destroy() { DESTROY }
}
fun main() {
  var failed = 0
  fun test(name: String, body: () -> Unit) {
    try { body(); println("PASS: $name") }
    catch (error: Throwable) { failed++; println("FAIL: $name: $error") }
  }
  test("empty cache and repeated teardown") {
    val c = Context(); c.destroy(); c.destroy(); check(c.cachedDatabases.isEmpty())
  }
  test("all context connections close once") {
    val c = Context(); val dbs = List(4) { NativeDatabase() }
    c.cachedDatabases.addAll(dbs); c.destroy(); c.destroy()
    check(c.cachedDatabases.isEmpty())
    check(dbs.all { it.closed && it.attempts == 1 })
  }
  test("one failed close does not strand later connections") {
    val c = Context(); val dbs = listOf(NativeDatabase(true), NativeDatabase(), NativeDatabase())
    c.cachedDatabases.addAll(dbs); c.destroy()
    check(c.cachedDatabases.isEmpty()); check(dbs.all { it.attempts == 1 })
    check(dbs.drop(1).all { it.closed })
  }
  test("20 context reloads retain no previous connections") {
    val all = mutableListOf<NativeDatabase>()
    repeat(20) {
      val c = Context(); val dbs = List(3) { NativeDatabase() }
      all.addAll(dbs); c.cachedDatabases.addAll(dbs); c.destroy()
      check(all.all { it.closed && it.attempts == 1 })
    }
  }
  check(failed == 0) { "$failed teardown regressions" }
}
'''.replace('METHOD', method).replace('DESTROY', destroy)

compiler = os.environ.get('KOTLINC') or shutil.which('kotlinc')
cache = Path(os.environ.get('GRADLE_USER_HOME', str(Path.home() / '.gradle'))) / 'caches/modules-2/files-2.1'
version = os.environ.get('KOTLIN_TEST_VERSION', '2.1.20')


def jar(group, name, version):
    files = list((cache / group / name / version).glob('*/*.jar'))
    assert len(files) == 1, f'Expected cached {name} {version}; run Android Gradle first or set KOTLINC'
    return str(files[0])


with tempfile.TemporaryDirectory(prefix='hiraia-sqlite-') as temporary:
    directory = Path(temporary)
    file = directory / 'SQLiteTeardownTest.kt'
    file.write_text(test)
    output = directory / 'classes'
    if compiler:
        # A standalone kotlinc distribution supplies its own runtime in this jar.
        output = directory / 'test.jar'
        subprocess.run([compiler, str(file), '-include-runtime', '-d', str(output)], check=True, timeout=90)
        command = ['java', '-jar', str(output)]
    else:
        libraries = [jar('org.jetbrains.kotlin', name, version) for name in
                     ['kotlin-compiler-embeddable', 'kotlin-stdlib', 'kotlin-script-runtime', 'kotlin-reflect']]
        libraries += [jar('org.jetbrains.intellij.deps', 'trove4j', '1.0.20200330'),
                      jar('org.jetbrains.kotlinx', 'kotlinx-coroutines-core-jvm', '1.8.0'),
                      jar('org.jetbrains', 'annotations', '13.0')]
        classpath = os.pathsep.join(libraries)
        subprocess.run(['java', '-Xmx512m', '-cp', classpath, 'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler',
                        '-no-stdlib', '-no-reflect', '-classpath', classpath, '-d', str(output), str(file)], check=True, timeout=90)
        command = ['java', '-cp', str(output) + os.pathsep + classpath, 'SQLiteTeardownTestKt']
    subprocess.run(command, check=True, timeout=30)
