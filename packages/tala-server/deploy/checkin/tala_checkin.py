#!/usr/bin/env python3
"""Tala's hooks into the shared check-in gate (deploy/checkin_gate.py, frozen v2). Fail-closed.

The web deploy (deploy.sh) and its rollback, the Android build and the Android publication stage, switch, restart,
build or publish nothing until the gate has passed on a FULL clean release checkout: the repository this file is
committed in, which must be exactly the remote ref in HIRAIA_RELEASE_REF and match the owner-generated review in
HIRAIA_CHECKIN_REVIEW. That full checkout is the authority. The web release is then built from an exact projection of
the supported host set of the verified commit, written straight from Git's objects and byte-verified against them
(PROJECTION-CONTRACT.md). A copied script, a sparse or dirty checkout, a different gate, or evidence inside a checkout
is refused. Rollback only returns to a retained release or APK that its own receipt validated and whose bytes still
match it: no build, no new source.

    python3 -I -B <checkout>/packages/tala-server/deploy/checkin/tala_checkin.py <command> ...

deploy.sh calls preflight, project, verify-release, health, finish, restore-check, restore-receipt, rollback-check and
rollback-receipt; an operator runs build-apk, publish-apk and rollback-apk; projection-check.sh runs export-projection
and check-projection. Every record is created exclusively, outside every checkout. Stdlib only (Python 3.12, as on the
host). Runbook: ../README.md, "Check-in gate".
"""
import argparse
import contextlib
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import tempfile
import types
import urllib.parse

GATE_SHA256 = 'eddf0a48f15dc02507e1a6d7a1d914f5d0b0bdd0321db0ca991b017c7ebda285'  # the shared frozen gate, v2
REPOSITORY = 'https://github.com/helloluis/hiraia'
HOOK = 'packages/tala-server/deploy/checkin/tala_checkin.py'
WEB_BUILD = 'packages/tala-web/.next'
BUILD_FILES = ()  # nothing else: the real install + build wrote no file outside node_modules and the web build
VERSION_FILE = 'packages/tala-server/src/modules/core/version.ts'
LOCK_FILES = ('pnpm-lock.yaml', 'node_modules/.pnpm/lock.yaml', 'node_modules/.modules.yaml')
INSTALL = 'CI=true pnpm install --frozen-lockfile --filter "@hiraia/tala-web..."'
RECORDS = ('source-manifest.json', 'build-manifest.json', 'lock-record.json')
FRESH = ('fresh-before-projection.json', 'fresh-before-switch.json')  # fresh gate proofs of the full checkout
TAG = re.compile(r'[A-Za-z0-9][A-Za-z0-9._-]{0,39}')  # also what the server accepts as TALA_BUILD_ID (1-40 chars)
# Published names (nginx serves exactly these) -> (manifest name, build variant)
APK_PAIRS = {'tala.apk': ('tala-apk.json', 'demo'), 'tala-with-qvac.apk': ('tala-with-qvac-apk.json', 'with-qvac')}
# The existing Android build route, unchanged (packages/tala-mobile/DEMO-APK.md, QVAC-IMPLEMENTATION.md)
APK_VARIANTS = {
    'demo': ('packages/tala-mobile/scripts/build-demo.sh', {}, 'tala.apk', 'tala-apk.json'),
    'with-qvac': ('packages/tala-mobile/scripts/build-variant.sh', {'TALA_QVAC': '1'}, 'tala-with-qvac.apk',
                  'tala-with-qvac-apk.json'),
    'standard-check': ('packages/tala-mobile/scripts/build-variant.sh', {'TALA_QVAC': '0'}, 'tala-standard-check.apk',
                       'tala-standard-check-apk.json'),
}
# sign-demo.sh, demo-manifest.cjs and variant-manifest.cjs always write here; the wrapper cannot move them.
APK_OUT = Path('/tmp/tala-apk')
# The Android build projection (docs/tala/desktop/ANDROID-BUILD-WORKSPACE.md): these trees and files of the verified
# commit at their own paths, plus the reviewed build-workspace metadata as the projection's root install metadata.
ANDROID_TREES = ('packages/tala-mobile/', 'packages/tala-core/', 'packages/tala-web/', 'packages/tala-server/',
                 'packages/brand/')
ANDROID_FILES = ('packages/tala-desktop/scripts/build-offline.cjs',  # the shared reader builder build-demo.sh runs
                 'packages/tala-desktop/scripts/checkin.cjs',  # its only local require (fixturePaths, android mode)
                 'tsconfig.base.json')  # extended by tala-web's tsconfig.json, which build-offline.cjs gives esbuild
ANDROID_ROOT = {name: f'packages/tala-mobile/build-workspace/{name}'
                for name in ('package.json', 'pnpm-workspace.yaml', 'pnpm-lock.yaml', '.npmrc')}
ANDROID_LOCK_SHA256 = 'b7146d28e36abd584badb6e07d53265a5ffeb9ccbc572eb43bf016595d590405'  # reviewed build-workspace lock
ANDROID_TOOLS = {'node': 'v22.23.4', 'pnpm': '9.15.9'}
ANDROID_SCRIPT = 'packages/tala-mobile/scripts/build-demo.sh'
# What the unchanged recipe writes inside the projection: build-demo.sh runs build-offline.cjs android, `pnpm export`
# (expo export + check-budget.mjs, which writes nothing), `expo prebuild --platform android` and
# `gradlew :app:assembleRelease`; sign-demo.sh and demo-manifest.cjs write only to /tmp/tala-apk. Any other file added
# by the build is refused. (tala-activity is excluded from autolinking, so its Gradle build is not an output.)
ANDROID_OUTPUTS = (
    'packages/tala-mobile/modules/tala-offline/android/src/main/assets/tala-offline/',  # build-offline.cjs android
    'packages/tala-mobile/dist/',  # expo export (the owner's evidence lists its files)
    'packages/tala-mobile/.expo/',  # Expo CLI state from export and prebuild
    'packages/tala-mobile/android/',  # expo prebuild's native project with its Gradle build and caches
    'packages/tala-mobile/modules/tala-offline/android/build/',  # Gradle's build of the autolinked offline module
)  # and every node_modules/ (the frozen install, bound by the lock record; listed, not hashed)
OUTPUT_ENTRIES_CAP = 20000  # per-file entries recorded per output root; beyond it, counted and digested
SIGNING = ('tala-next-demo.keystore', 'tala-next-demo-signing.env')  # sign-demo.sh makes a NEW key if either is missing
PREFLIGHT_LABEL = 'existing-file preflight (metadata only; not cryptographic signer proof)'
EXPECTED_SIGNER = {'bytes': 22785838, 'sha256': 'e57b860b106e3447f5458bea722f3f4bcee41d6186d0c346d5b98571b629195e'}
CANDIDATE_IDENTITY = {'package': 'com.hiraia.tala.next', 'versionCode': '3', 'versionName': '1.0.0-demo.3'}
BUILD_TOOLS = 'build-tools/36.0.0'  # the SDK build tools sign-demo.sh signs with
CURL = '/usr/bin/curl'
READBACK_UA = 'tala-checkin-readback/1'
LOCK_DIR = '.promotion-lock'  # the publication lock convention of stage-release.py: mkdir, fail closed, removed after


class Refused(RuntimeError):
    pass


def now():
    return dt.datetime.now(dt.timezone.utc).isoformat()


def stamp():
    return dt.datetime.now(dt.timezone.utc).strftime('%Y%m%dT%H%M%S.%fZ')


def json_bytes(value):
    return (json.dumps(value, indent=1, sort_keys=True) + '\n').encode()


def digest_bytes(data):
    return {'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()}


def digest(path):
    h, size = hashlib.sha256(), 0
    with open(path, 'rb') as stream:
        for chunk in iter(lambda: stream.read(1 << 20), b''):
            h.update(chunk)
            size += len(chunk)
    return {'bytes': size, 'sha256': h.hexdigest()}


def git(cwd, *args):
    result = subprocess.run(['git', '-C', str(cwd), *args], capture_output=True)
    if result.returncode:
        raise Refused(f'git {args[0]} failed in {cwd}')
    return result.stdout.decode().strip()


def checkout_root():
    """The release checkout is the repository this file is committed in; a copy outside one is refused."""
    here = Path(__file__).resolve()
    try:
        top = Path(git(here.parent, 'rev-parse', '--show-toplevel')).resolve()
    except Refused:
        raise Refused('Run the deploy kit from the full release checkout, not a copy (README: "Check-in gate")') from None
    if here != top / HOOK:
        raise Refused(f'This hook is not {HOOK} of the release checkout')
    return top


def load_gate(root):
    """Runs exactly the bytes that match the frozen gate's digest (no import path, no second read)."""
    path = root / 'deploy/checkin_gate.py'
    source = path.read_bytes()
    if hashlib.sha256(source).hexdigest() != GATE_SHA256:
        raise Refused('deploy/checkin_gate.py is not the frozen shared gate (v2) these hooks were reviewed with')
    gate = types.ModuleType('checkin_gate')
    gate.__file__ = str(path)
    exec(compile(source, str(path), 'exec'), gate.__dict__)
    if gate.policy(root).get('repository') != REPOSITORY:
        raise Refused(f'deploy/checkin-policy.json must pin {REPOSITORY}')
    return gate


def new_run(gate, path, *roots):
    """A fresh evidence directory for one run, outside every checkout; nothing in it is ever replaced."""
    run = Path(path).resolve()
    for root in roots:
        gate.external(root, run)
    run.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    run.mkdir(mode=0o700)
    return run


def load_run(path):
    run = Path(path).resolve()
    return run, json.loads((run / 'preflight.json').read_text())


def write_new(path, data):
    with open(path, 'xb') as out:
        out.write(data)


def checked_tag(tag):
    if not TAG.fullmatch(tag):
        raise Refused('A release tag is 1-40 letters, digits, ".", "_" or "-", starting with a letter or digit')
    return tag


# --- the supported host set, projected exactly from the verified commit ----------------------------------------------

# What the host has always built from (its sparse checkout), and what the desktop workflow's web build uses: every file
# at the repository root, /patches/, /scripts/fix-qvac-win32.mjs and these four packages. Anything else (for example
# packages/tala-mobile, whose dependencies the root lock does not cover) is not in the projection, so the unchanged
# lock installs frozen.
HOST_DIRS = ('patches/', 'packages/tala-core/', 'packages/tala-server/', 'packages/tala-web/', 'packages/brand/')
HOST_FILES = ('scripts/fix-qvac-win32.mjs',)


def in_host_set(path):
    return '/' not in path or path in HOST_FILES or path.startswith(HOST_DIRS)


def object_id(kind, data, fmt):
    return hashlib.new(fmt, b'%s %d\0' % (kind, len(data)) + data).hexdigest()


def host_entries(root, commit, select=in_host_set):
    """(mode, object id, path) of every file of the host set at the commit, exactly as Git stores it."""
    listing = subprocess.run(['git', '-C', str(root), 'ls-tree', '-r', '-z', '--full-tree', commit],
                             capture_output=True, check=True).stdout.decode()
    rows = []
    for item in filter(None, listing.split('\0')):
        meta, path = item.split('\t', 1)
        mode, kind, oid = meta.split(' ')
        if not select(path):
            continue
        if kind != 'blob' or mode not in ('100644', '100755', '120000'):
            raise Refused(f'Unsupported entry in the host set: {mode} {kind} {path}')
        rows.append((mode, oid, path))
    return rows


def tree_id(entries, fmt):
    """The Git tree id of exactly these files (what `git write-tree` gives for an index holding only them)."""
    top = {}
    for mode, oid, path in entries:
        node = top
        *dirs, name = path.split('/')
        for d in dirs:
            node = node.setdefault(d, {})
        node[name] = (mode, oid)

    def write(node):
        items = []
        for name, value in node.items():
            if isinstance(value, dict):
                items.append(((name + '/').encode(), b'40000 ' + name.encode() + b'\0' + bytes.fromhex(write(value))))
            else:
                items.append((name.encode(), value[0].encode() + b' ' + name.encode() + b'\0' + bytes.fromhex(value[1])))
        return object_id(b'tree', b''.join(entry for _, entry in sorted(items)), fmt)

    return write(top)


def export_projection(root, commit, dest):
    """Writes the host set of the commit into a NEW directory straight from Git's objects (no checkout, no filters,
    no LFS smudge, no line-ending conversion) and returns its record: commit, tree id and every file's object id."""
    fmt = git(root, 'rev-parse', '--show-object-format')
    entries = host_entries(root, commit)
    dest = Path(dest)
    dest.mkdir(mode=0o755)
    files = []
    with subprocess.Popen(['git', '-C', str(root), 'cat-file', '--batch'], stdin=subprocess.PIPE,
                          stdout=subprocess.PIPE) as cat:
        for mode, oid, path in entries:
            cat.stdin.write(oid.encode() + b'\n')
            cat.stdin.flush()
            head = cat.stdout.readline().split()
            if len(head) != 3 or head[0].decode() != oid or head[1] != b'blob':
                raise Refused(f'Git did not return the blob for {path}')
            data = cat.stdout.read(int(head[2]))
            cat.stdout.read(1)
            target = dest / path
            target.parent.mkdir(mode=0o755, parents=True, exist_ok=True)
            if mode == '120000':
                os.symlink(os.fsdecode(data), target)
            else:
                with open(target, 'xb') as out:
                    out.write(data)
                os.chmod(target, 0o755 if mode == '100755' else 0o644)
            files.append({'path': path, 'mode': mode, 'oid': oid, **digest_bytes(data)})
        cat.stdin.close()
    return {'schema': 1, 'commit': commit, 'objectFormat': fmt, 'tree': tree_id(entries, fmt),
            'hostSet': {'rootFiles': True, 'dirs': list(HOST_DIRS), 'files': list(HOST_FILES)}, 'files': files}


def is_build_output(path):
    """Written by the install and the build, never by Git: dependencies and the web build (recorded separately)."""
    parts = path.split('/')
    return 'node_modules' in parts or path.startswith(WEB_BUILD + '/') or path in BUILD_FILES


def release_files(release):
    """Every file or link under a release directory except build outputs (relative POSIX paths)."""
    found, base = [], Path(release)
    for top, dirs, names in os.walk(base):
        rel = Path(top).relative_to(base).as_posix()
        prefix = '' if rel == '.' else rel + '/'
        links = [d for d in dirs if (Path(top) / d).is_symlink()]  # listed, never followed
        dirs[:] = [d for d in dirs if d not in links and d != 'node_modules' and prefix + d != WEB_BUILD]
        found += [prefix + n for n in names + links if not is_build_output(prefix + n)]
    return sorted(found)


def verify_projection(release, record, extras=True):
    """The release holds exactly the commit's host set: same bytes, modes and links, and (unless `extras` is False,
    after a build that writes its own outputs) nothing else outside the build outputs."""
    fmt, release, listed = record['objectFormat'], Path(release), set()
    for f in record['files']:
        p = release / f['path']
        if f['mode'] == '120000':
            if not p.is_symlink():
                raise Refused(f"{f['path']} is not the link the commit has")
            data = os.fsencode(os.readlink(p))
        else:
            if p.is_symlink() or not p.is_file():
                raise Refused(f"{f['path']} is missing from the release")
            data = p.read_bytes()
            if bool(p.stat().st_mode & 0o100) != (f['mode'] == '100755'):
                raise Refused(f"{f['path']} has a different mode than the commit")
        if object_id(b'blob', data, fmt) != f['oid'] or digest_bytes(data) != {'bytes': f['bytes'], 'sha256': f['sha256']}:
            raise Refused(f"{f['path']} differs from the commit")
        listed.add(f['path'])
    extra = [p for p in release_files(release) if p not in listed] if extras else []
    if extra:
        raise Refused(f'Files outside the commit in the release: {", ".join(extra[:5])}')




def web_build(release):
    """The web build as exact bytes: every file under packages/tala-web/.next except the runtime cache (the only part
    the service may write) and the build traces."""
    out = Path(release) / WEB_BUILD
    if not (out / 'BUILD_ID').is_file():
        raise Refused(f'No web build in {release}')
    rows = []

    def walk(folder, prefix):
        with os.scandir(folder) as found:
            entries = sorted(found, key=lambda e: e.name)
        for entry in entries:
            name = prefix + entry.name
            if name == 'cache' or (not prefix and entry.name.startswith('trace')):
                continue
            if entry.is_symlink():
                rows.append({'path': name, 'symlink': os.readlink(entry.path)})
            elif entry.is_dir():
                walk(entry.path, name + '/')
            elif entry.is_file():
                rows.append({'path': name, **digest(entry.path)})
            else:
                raise Refused('Unexpected file type in the web build: ' + name)

    walk(out, '')
    return json_bytes({'schema': 1, 'build': WEB_BUILD, 'buildId': (out / 'BUILD_ID').read_text().strip(), 'files': rows})


def lock_record(release):
    """Lock integrity of the install, not a hash of node_modules: the unchanged lock and what pnpm recorded it installed."""
    files = {}
    for rel in LOCK_FILES:
        p = Path(release) / rel
        if not p.is_file():
            raise Refused(f'No {rel} in {release}: the frozen install did not complete')
        files[rel] = digest(p)
    return json_bytes({'schema': 1, 'install': INSTALL, 'files': files})


def check_release(run_or_records, release):
    """The retained release is still exactly what its records say: projection, web build and lock integrity."""
    records = Path(run_or_records)
    verify_projection(release, json.loads((records / 'source-manifest.json').read_text()))
    if web_build(release) != (records / 'build-manifest.json').read_bytes():
        raise Refused('The web build is not byte-identical to its record')
    if lock_record(release) != (records / 'lock-record.json').read_bytes():
        raise Refused('The installed dependencies are not the recorded ones (lock integrity)')


def tree_fingerprint(release):
    """Every file and link of a release directory except dependencies, the runtime cache and a Git pointer."""
    base, rows = Path(release), []
    for top, dirs, names in os.walk(base):
        rel = Path(top).relative_to(base).as_posix()
        prefix = '' if rel == '.' else rel + '/'
        links = [d for d in dirs if (Path(top) / d).is_symlink()]
        dirs[:] = [d for d in dirs if d not in links and d != 'node_modules' and prefix + d != WEB_BUILD + '/cache']
        for name in names + links:
            path, p = prefix + name, Path(top) / name
            if path != '.git':
                rows.append([path, 'link:' + os.readlink(p) if p.is_symlink() else digest(p)['sha256']])
    return digest_bytes(json_bytes(sorted(rows)))


def release_record(path):
    """Identity of a release directory (a projection, or a pre-gate Git worktree): path, commit if a worktree, a
    fingerprint of everything but dependencies and cache, and the health label it must answer with."""
    if not path:
        return None
    release = Path(path).resolve()
    top = subprocess.run(['git', '-C', str(release), 'rev-parse', '--show-toplevel'], capture_output=True)
    commit = None
    if top.returncode == 0 and Path(top.stdout.decode().strip()).resolve() == release:
        commit = git(release, 'rev-parse', 'HEAD')
    try:
        label = health_label(release, release.name)
    except (Refused, OSError):
        label = None
    return {'path': str(release), 'commit': commit, 'fingerprint': tree_fingerprint(release), 'healthLabel': label}


def server_version(release):
    found = re.search(r"export const SERVER_VERSION = '([0-9A-Za-z.-]+)';", (Path(release) / VERSION_FILE).read_text())
    if not found:
        raise Refused(f'No SERVER_VERSION in {VERSION_FILE}')
    return found.group(1)


def health_label(release, build):
    """What GET /api/v1/health reports for this release: <SERVER_VERSION>+<TALA_BUILD_ID> (the tag)."""
    return f'{server_version(release)}+{checked_tag(build)}'


def check_health(path, label):
    try:
        body = json.loads(Path(path).read_text())
    except (OSError, ValueError):
        raise Refused('The health response is not JSON') from None
    if not isinstance(body, dict) or body.get('ok') is not True:
        raise Refused('The health response does not say "ok": true')
    if body.get('version') != label:
        raise Refused(f"The health response is from {body.get('version')!r}, not {label!r}")
    return body


# --- web deploy (deploy.sh) ----------------------------------------------------------------------------------------

def preflight(gate, root, a):
    tag = checked_tag(a.tag)
    if os.environ.get('HIRAIA_RELEASE_REF') != f'refs/tags/{tag}':
        raise Refused(f'HIRAIA_RELEASE_REF must be exactly refs/tags/{tag} for this deploy')
    head = git(root, 'rev-parse', 'HEAD')
    try:
        tagged = git(root, 'rev-parse', '--verify', '--quiet', f'refs/tags/{tag}^{{commit}}')
    except Refused:
        tagged = None
    if tagged != head:
        raise Refused(f'The release checkout is not at {tag}: fetch the tag and check it out (detached) first')
    release = Path(a.release).resolve()
    previous = Path(a.previous).resolve() if a.previous else None
    if previous == release:
        raise Refused(f'{tag} is already live; nothing is rebuilt in place (use --rollback for a retained release)')
    if release.exists() or release.is_symlink():
        raise Refused(f'{release} exists: a retained release is never rebuilt in place (roll back to it with its '
                      'receipt, or move it aside once you know it is not needed)')
    a.run_dir = new_run(gate, a.run, root, release)
    proof = gate.verify(root, head)
    proof['tala'] = {'mode': 'deploy', 'tag': tag, 'checkout': str(root), 'release': str(release),
                     'healthLabel': health_label(root, tag), 'previous': release_record(previous)}
    gate.write_json(a.run_dir / 'preflight.json', proof)
    print(proof['commit'])


def project(gate, root, a):
    a.run_dir, pre = load_run(a.run)
    release = Path(a.release).resolve()
    if pre['tala'].get('mode') != 'deploy' or str(release) != pre['tala']['release']:
        raise Refused('Not the release this run verified')
    # Fresh, immediately before the export: the full checkout is still clean, reviewed and exactly the remote tag.
    gate.write_json(a.run_dir / FRESH[0], gate.verify(root, pre['commit']))
    record = export_projection(root, pre['commit'], release)
    verify_projection(release, record)
    write_new(a.run_dir / 'source-manifest.json', json_bytes(record))


def verify_release(gate, root, a):
    a.run_dir, pre = load_run(a.run)
    release = Path(pre['tala']['release'])
    # Fresh, immediately before anything is recorded and before the switch: the full checkout is still clean,
    # reviewed and exactly the remote tag. A failure stops deploy.sh with nothing switched or restarted.
    gate.write_json(a.run_dir / FRESH[1], gate.verify(root, pre['commit']))
    verify_projection(release, json.loads((a.run_dir / 'source-manifest.json').read_text()))
    write_new(a.run_dir / 'build-manifest.json', web_build(release))
    write_new(a.run_dir / 'lock-record.json', lock_record(release))


def health(gate, root, a):
    a.run_dir, pre = load_run(a.run)
    label = pre['tala']['healthLabel'] if a.which == 'new' else (pre['tala'].get('previous') or {}).get('healthLabel')
    if not label:
        raise Refused('No health label is recorded for that release')
    check_health(a.file, label)


def finish(gate, root, a):
    a.run_dir, pre = load_run(a.run)
    tala, run = pre['tala'], a.run_dir
    check_release(run, tala['release'])
    body = check_health(run / 'health.json', tala['healthLabel'])
    gate.receipt(root, pre, run / 'receipt.json', [gate.artifact(run / n) for n in RECORDS + FRESH],
                 operation=f"tala-web-deploy tag={tala['tag']} release={tala['release']}",
                 verification=f"GET /api/v1/health after the restart: ok true, version {body['version']}")


def restore_check(gate, root, a):
    a.run_dir, pre = load_run(a.run)
    record = pre['tala'].get('previous')
    if not record or record['path'] != str(Path(a.release).resolve()) or not record['healthLabel']:
        raise Refused('Only the release that was live at preflight can be put back')
    if release_record(a.release) != record:
        raise Refused('The previous release changed since preflight; it is not put back (recover by hand)')


def restore_receipt(gate, root, a):
    a.run_dir, pre = load_run(a.run)
    health_file = a.run_dir / 'restore-health.json'
    gate.write_json(a.run_dir / 'recovery.json', {
        'schema': 1, 'operation': 'tala-web-put-back', 'restored': pre['tala']['previous'],
        'abandoned': {'mode': pre['tala']['mode'], 'release': pre['tala']['release'], 'commit': pre['commit']},
        'healthy': a.healthy == '1',
        'health': health_file.read_text(errors='replace')[:300] if health_file.is_file() else None,
        'completedAt': now()})


def rollback_check(gate, root, a):
    tag = checked_tag(a.tag)
    target = Path(a.release).resolve()
    previous = Path(a.previous).resolve() if a.previous else None
    if previous == target:
        raise Refused(f'{tag} is already live')
    a.run_dir = new_run(gate, a.run, root, target)
    proof = gate.verify(root)  # the tooling checkout passes the gate; a rollback deploys no source of its own
    path = Path(a.recovery_receipt).resolve()
    for r in (root, target):
        gate.external(r, path)
    validated = json.loads(path.read_text())
    remote = validated.get('remote') or {}
    if (validated.get('operation') != f'tala-web-deploy tag={tag} release={target}'
            or remote.get('ref') != f'refs/tags/{tag}' or remote.get('commit') != validated.get('commit')):
        raise Refused('The recovery receipt is not the validated deploy of this retained release')
    bound = {x.get('name'): x for x in validated.get('artifacts') or []}
    if sorted(bound) != sorted(RECORDS + FRESH):
        raise Refused('The recovery receipt does not bind the release records and its fresh source checks')
    for name in bound:
        if digest(path.parent / name) != {k: bound[name].get(k) for k in ('bytes', 'sha256')}:
            raise Refused(f'{name} beside the recovery receipt is not the one it bound')
    source = json.loads((path.parent / 'source-manifest.json').read_text())
    if source.get('commit') != validated['commit']:
        raise Refused('The recovery receipt and its source record name different commits')
    check_release(path.parent, target)
    proof['tala'] = {'mode': 'rollback', 'tag': tag, 'checkout': str(root), 'release': str(target),
                     'healthLabel': health_label(target, tag), 'previous': release_record(previous),
                     'recoveryReceipt': {'path': str(path), **digest(path)},
                     'target': {'commit': validated['commit'], 'projectionTree': source['tree']}}
    gate.write_json(a.run_dir / 'preflight.json', proof)
    for name in RECORDS:
        write_new(a.run_dir / name, (path.parent / name).read_bytes())


def rollback_receipt(gate, root, a):
    a.run_dir, pre = load_run(a.run)
    tala = pre['tala']
    if tala.get('mode') != 'rollback':
        raise Refused('Not a rollback run')
    check_release(a.run_dir, tala['release'])
    body = check_health(a.run_dir / 'health.json', tala['healthLabel'])
    gate.receipt(root, pre, a.run_dir / 'receipt.json', [gate.artifact(a.run_dir / n) for n in RECORDS],
                 operation=f"tala-web-rollback tag={tala['tag']} release={tala['release']}",
                 verification=f"recovery receipt sha256 {tala['recoveryReceipt']['sha256']}; "
                              f"GET /api/v1/health after the restart: ok true, version {body['version']}")


# --- the projection contract (projection-check.sh) -------------------------------------------------------------------

def export_check(gate, root, a):
    commit = git(root, 'rev-parse', '--verify', f'{a.commit}^{{commit}}')
    for p in (a.dest, a.record):
        gate.external(root, p)
    record = export_projection(root, commit, a.dest)
    verify_projection(a.dest, record)
    write_new(Path(a.record), json_bytes(record))
    print(f"{commit} {record['tree']} {len(record['files'])} {sum(f['bytes'] for f in record['files'])}")


def projection_check(gate, root, a):
    record = json.loads(Path(a.record).read_text())
    verify_projection(a.dest, record)
    print(f"projection {record['tree']} still byte-identical to {record['commit']}")
    print(f"lock record sha256 {digest_bytes(lock_record(a.dest))['sha256']}")
    print(f"web build record sha256 {digest_bytes(web_build(a.dest))['sha256']}")


# --- Android build and publication ---------------------------------------------------------------------------------

def apk_names(apk, manifest):
    pair = APK_PAIRS.get(apk.name)
    if not pair or pair[0] != manifest.name:
        raise Refused('Publish tala.apk with tala-apk.json, or tala-with-qvac.apk with tala-with-qvac-apk.json')
    return (apk.name, manifest.name), pair[1]


def put(src, dst, expected):
    """Atomic replace; the staged copy must be exactly the expected file BEFORE it is renamed into place, and it is
    already readable when it lands."""
    tmp = dst.with_name(f'.{dst.name}.tala-new')
    try:
        shutil.copyfile(src, tmp)
        with open(tmp, 'rb') as stream:
            os.fsync(stream.fileno())
        if digest(tmp) != expected:
            raise Refused(f'The staged copy of {dst.name} is not the expected file; it was not put in place')
        os.chmod(tmp, 0o644)
        os.replace(tmp, dst)
    finally:
        tmp.unlink(missing_ok=True)


def retain(store, apk, manifest, expected=None):
    """Immutable copy of one APK + manifest pair, named by both digests: `expected` (the receipt's) or, without it,
    the sources' digests taken first. Every copy is checked against them BEFORE the folder is put in place; an
    identical retry is accepted. A copy that differs is refused, and the incomplete attempt is kept with its reason."""
    names, _ = apk_names(apk, manifest)
    want = expected or [digest(apk), digest(manifest)]
    kept = Path(store).resolve() / f"{want[0]['sha256']}.{want[1]['sha256']}"
    if kept.exists():
        if any(digest(kept / n) != w for n, w in zip(names, want)):
            raise Refused(f'Different bytes at an existing retained identity: {kept}')
        return kept
    kept.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    tmp = kept.with_name(f'.{kept.name}.new')
    tmp.mkdir(mode=0o700)
    for name, src in zip(names, (apk, manifest)):
        shutil.copyfile(src, tmp / name)
        os.chmod(tmp / name, 0o444)
    copied = [digest(tmp / n) for n in names]
    if copied != want:
        attempt = kept.with_name(f'.{kept.name}.refused-{stamp()}')
        (tmp / 'REFUSED.json').write_text(json.dumps({
            'reason': 'a source changed between its digest and the copy', 'expected': dict(zip(names, want)),
            'copied': dict(zip(names, copied)), 'at': now()}, indent=1) + '\n')
        os.rename(tmp, attempt)  # kept as evidence, never deleted
        raise Refused(f'A file changed while it was copied for retention; nothing was retained (attempt kept in '
                      f'{attempt})')
    os.rename(tmp, kept)
    return kept


@contextlib.contextmanager
def promotion_lock(dest):
    """The publication lock stage-release.py uses for desktop sets: a directory only one operator can create."""
    lock = Path(dest) / LOCK_DIR
    try:
        lock.mkdir()
    except FileExistsError:
        raise Refused(f'Another publication holds {lock}; nothing was replaced') from None
    try:
        yield
    finally:
        lock.rmdir()


def live_state(dest, names):
    return {n: digest(Path(dest) / n) if (Path(dest) / n).is_file() else None for n in names}


def check_expected(live, names, expected):
    """Compare-and-swap: the operator names the APK they expect to replace (or "absent")."""
    if bool(live[names[0]]) != bool(live[names[1]]):
        raise Refused('Only one file of the live pair exists; put it right by hand first')
    found = live[names[0]]['sha256'] if live[names[0]] else 'absent'
    if found != expected:
        raise Refused(f'The live {names[0]} is {found}, not the expected {expected}; nothing was replaced')


def curl_version():
    first = subprocess.run([CURL, '--version'], capture_output=True, text=True).stdout.splitlines()
    return first[0].split(' (')[0] if first else 'curl'


def curl_get(url, workdir):
    """One full-TLS HTTPS GET with a named client (Cloudflare refuses Python's stock client for this site)."""
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme != 'https' or parsed.username or parsed.password:
        raise Refused('Read-back must use credential-free HTTPS')
    fd, tmp = tempfile.mkstemp(dir=workdir, prefix='.read-back-')
    os.close(fd)
    try:
        result = subprocess.run([CURL, '-q', '--silent', '--show-error', '--fail', '--proto', '=https', '--tlsv1.2',
                                 '--max-time', '900', '--user-agent', READBACK_UA, '--header', 'Cache-Control: no-cache',
                                 '--output', tmp, '--write-out', '%{http_code} %{ssl_verify_result}', url],
                                capture_output=True, text=True)
        if result.returncode:
            raise Refused(f'Read-back of {url} failed (curl exit {result.returncode}): {result.stderr.strip()[:200]}')
        status, verified = (result.stdout.split() + ['', ''])[:2]
        if status != '200' or verified != '0':
            raise Refused(f'Read-back of {url}: HTTP {status}, TLS verification result {verified}')
        return {'url': url, 'client': f'{curl_version()}, user agent {READBACK_UA}', 'httpStatus': 200,
                'tlsVerified': True, **digest(tmp), 'at': now()}
    finally:
        os.unlink(tmp)


def read_back(dest, names, base_url, token, workdir, expected):
    """Each published file must be the EXPECTED file (the receipt's, fixed before the swap) on disk, at its stable
    address (what /download links to) and with a cache-bust. Never re-baselined to whatever landed."""
    artifacts = []
    for name in names:
        local = digest(Path(dest) / name)
        if local != expected[name]:
            raise Refused(f"The published {name} is {local['sha256']}, not the recorded {expected[name]['sha256']}")
        stable = curl_get(f'{base_url}/{name}', workdir)
        busted = curl_get(f'{base_url}/{name}?sha256={token}', workdir)
        for proof in (stable, busted):
            if {k: proof[k] for k in ('bytes', 'sha256')} != expected[name]:
                raise Refused(f"{proof['url']} does not serve the recorded {name}")
        artifacts.append({'name': name, **expected[name], 'url': stable['url'],
                          'verification': 'curl-full-tls-read-back', 'readBack': {'stableAlias': stable, 'cacheBust': busted}})
    return artifacts


def swap(gate, a, pair, before, names, proof, operation, verification, expected, before_expected):
    """APK first (the page reads the manifest), then the read-back, then the receipt. ANY failure on the way, the
    second write included, puts back exactly the pair that was live before (or removes the new one)."""
    dest = Path(a.dest).resolve()
    # Immediately before the live writes: both retained files are still exactly the receipt's recorded files.
    for name in names:
        if digest(pair / name) != expected[name]:
            raise Refused(f'The retained {name} is not the recorded file any more; nothing was replaced')
    try:
        for name in names:
            put(pair / name, dest / name, expected[name])
        artifacts = read_back(dest, names, a.base_url, pair.name.split('.')[0], a.run_dir, expected)
        gate.receipt(a.root, proof, a.run_dir / 'receipt.json', artifacts, operation=operation, verification=verification)
    except BaseException as error:
        try:
            for name in names:
                if before:
                    put(before / name, dest / name, before_expected[name])
                else:
                    (dest / name).unlink(missing_ok=True)
            restored = str(before) if before else 'nothing was live; the new files were removed'
        except BaseException as again:
            restored = f'FAILED: {again}'
        gate.write_json(a.run_dir / 'recovery.json', {
            'schema': 1, 'operation': 'tala-android-put-back', 'restored': restored, 'abandoned': str(pair),
            'error': str(error) or type(error).__name__, 'completedAt': now()})
        if restored.startswith('FAILED'):
            raise Refused(f'Not published ({error}); the previous files could NOT be put back ({restored}): '
                          f'recover by hand from {before}') from None
        raise Refused(f'Not published ({error}); the files that were live before are back') from None


def publish_apk(gate, root, a):
    apk, manifest = Path(a.apk).resolve(), Path(a.manifest).resolve()
    names, variant = apk_names(apk, manifest)
    dest = Path(a.dest).resolve()
    with promotion_lock(dest):
        a.run_dir = new_run(gate, Path(a.evidence) / 'android' / f'{stamp()}-publish', root)
        proof = gate.verify(root)  # the publishing tooling itself passes the gate
        path = Path(a.build_receipt).resolve()
        gate.external(root, path)
        built = json.loads(path.read_text())
        if not str(built.get('operation', '')).startswith(f'tala-android-build {variant} '):
            raise Refused(f'Not a build receipt of the Tala Android {variant} build (written by build-apk)')
        ref, commit = (built.get('remote') or {}).get('ref'), built.get('commit')
        source = gate.verify_ref(root, REPOSITORY, ref, commit)  # historic artifact: its source is still its ref
        recorded = {x.get('name'): x for x in built.get('artifacts') or []}
        expected = {n: {k: (recorded.get(n) or {}).get(k) for k in ('bytes', 'sha256')} for n in names}
        for name, src in zip(names, (apk, manifest)):
            if expected[name] != digest(src):
                raise Refused(f'{name} is not the file its build receipt recorded')
        fields, apk_digest = json.loads(manifest.read_text()), digest(apk)
        if (fields.get('file') != f'/download/{names[0]}' or fields.get('sha256') != apk_digest['sha256']
                or fields.get('bytes') != apk_digest['bytes']):
            raise Refused(f'{names[1]} does not describe {names[0]} (file, sha256, bytes)')
        live = live_state(dest, names)
        check_expected(live, names, a.expected_live_sha256)
        proof['tala'] = {'mode': 'android-publish', 'checkout': str(root), 'source': source, 'live': live,
                         'buildReceipt': {'path': str(path), **digest(path)}, 'version': fields.get('version')}
        gate.write_json(a.run_dir / 'preflight.json', proof)
        pair = retain(a.retained, apk, manifest, expected=[expected[n] for n in names])
        before = retain(a.retained, *(dest / n for n in names)) if live[names[0]] else None
        # Refreshed immediately before the swap, after the retention copies.
        fresh = {'tooling': gate.verify(root), 'source': gate.verify_ref(root, REPOSITORY, ref, commit),
                 'live': live_state(dest, names), 'checkedAt': now()}
        if fresh['live'] != live:
            raise Refused('The live files changed since preflight; nothing was replaced')
        gate.write_json(a.run_dir / 'before-swap.json', fresh)
        proof['tala']['beforeSwap'] = fresh
        swap(gate, a, pair, before, names, proof,
             f"tala-android-publish {names[0]} version={fields.get('version')} sha256={apk_digest['sha256']}",
             f"build receipt sha256 {proof['tala']['buildReceipt']['sha256']} (source {commit} on {ref}, re-checked "
             f"before the swap); replaced {live[names[0]]['sha256'] if live[names[0]] else 'nothing'}; "
             "read back over HTTPS at the stable address and with a cache-bust", expected,
             {n: live[n] for n in names} if before else None)


def rollback_apk(gate, root, a):
    dest = Path(a.dest).resolve()
    with promotion_lock(dest):
        a.run_dir = new_run(gate, Path(a.evidence) / 'android' / f'{stamp()}-rollback', root)
        proof = gate.verify(root)
        path = Path(a.recovery_receipt).resolve()
        gate.external(root, path)
        validated = json.loads(path.read_text())
        if not str(validated.get('operation', '')).startswith(('tala-android-publish ', 'tala-android-rollback ')):
            raise Refused('The recovery receipt is not a validated Android publication')
        artifacts = validated.get('artifacts') or []
        names = tuple(x.get('name') for x in artifacts)
        if len(names) != 2 or (APK_PAIRS.get(names[0]) or ('',))[0] != names[1]:
            raise Refused('The recovery receipt does not name one APK and its manifest')
        pair = Path(a.retained).resolve() / f"{artifacts[0].get('sha256')}.{artifacts[1].get('sha256')}"
        expected = {x['name']: {k: x.get(k) for k in ('bytes', 'sha256')} for x in artifacts}

        def retained_matches():
            return all((pair / x['name']).is_file() and digest(pair / x['name']) == {k: x.get(k) for k in ('bytes', 'sha256')}
                       for x in artifacts)

        if not retained_matches():
            raise Refused('The retained pair is not byte-identical to its recovery receipt')
        live = live_state(dest, names)
        check_expected(live, names, a.expected_live_sha256)
        proof['tala'] = {'mode': 'android-rollback', 'checkout': str(root), 'pair': str(pair), 'live': live,
                         'recoveryReceipt': {'path': str(path), **digest(path)}}
        gate.write_json(a.run_dir / 'preflight.json', proof)
        before = retain(a.retained, *(dest / n for n in names)) if live[names[0]] else None
        fresh = {'tooling': gate.verify(root), 'live': live_state(dest, names), 'checkedAt': now()}
        if fresh['live'] != live or not retained_matches():
            raise Refused('The live files or the retained pair changed since preflight; nothing was replaced')
        gate.write_json(a.run_dir / 'before-swap.json', fresh)
        proof['tala']['beforeSwap'] = fresh
        swap(gate, a, pair, before, names, proof, f"tala-android-rollback {names[0]} sha256={artifacts[0]['sha256']}",
             f"recovery receipt sha256 {proof['tala']['recoveryReceipt']['sha256']}; retained pair re-checked before "
             "the swap; read back over HTTPS at the stable address and with a cache-bust", expected,
             {n: live[n] for n in names} if before else None)


def android_rows(root, commit):
    """(mode, object id, source path, projection path) of exactly the Android projection; each build-workspace file
    appears twice: at its own path in the mobile tree and as root install metadata."""
    wanted = set(ANDROID_FILES) | set(ANDROID_ROOT.values())
    rows = []
    for mode, oid, path in host_entries(root, commit, select=lambda p: p.startswith(ANDROID_TREES) or p in wanted):
        if path.startswith(ANDROID_TREES) or path in ANDROID_FILES:
            rows.append((mode, oid, path, path))
        rows += [(mode, oid, path, name) for name, source in ANDROID_ROOT.items() if source == path]
    missing = sorted(wanted - {r[2] for r in rows})
    if missing:
        raise Refused(f'The commit lacks {", ".join(missing)}')
    return rows


def export_android(root, commit, dest):
    """Writes the Android projection into a NEW folder straight from Git's objects and returns its record, with every
    file's source path, projection path, mode, object id and hashes, and the projection's tree id."""
    fmt = git(root, 'rev-parse', '--show-object-format')
    rows = android_rows(root, commit)
    dest = Path(dest)
    dest.mkdir(mode=0o755)
    files = []
    with subprocess.Popen(['git', '-C', str(root), 'cat-file', '--batch'], stdin=subprocess.PIPE,
                          stdout=subprocess.PIPE) as cat:
        for mode, oid, source, path in rows:
            cat.stdin.write(oid.encode() + b'\n')
            cat.stdin.flush()
            head = cat.stdout.readline().split()
            if len(head) != 3 or head[0].decode() != oid or head[1] != b'blob':
                raise Refused(f'Git did not return the blob for {source}')
            data = cat.stdout.read(int(head[2]))
            cat.stdout.read(1)
            target = dest / path
            target.parent.mkdir(mode=0o755, parents=True, exist_ok=True)
            if mode == '120000':
                os.symlink(os.fsdecode(data), target)
            else:
                with open(target, 'xb') as out:
                    out.write(data)
                os.chmod(target, 0o755 if mode == '100755' else 0o644)
            files.append({'source': source, 'path': path, 'mode': mode, 'oid': oid, **digest_bytes(data)})
        cat.stdin.close()
    return {'schema': 1, 'kind': 'tala-android-build-projection', 'commit': commit, 'objectFormat': fmt,
            'tree': tree_id([(m, o, p) for m, o, _, p in rows], fmt),
            'selection': {'trees': list(ANDROID_TREES), 'files': list(ANDROID_FILES), 'rootMetadata': ANDROID_ROOT},
            'files': files}


def android_tools():
    """Node and pnpm first on PATH at exactly the pinned versions (the dev box route: mise Node, corepack pnpm)."""
    found = {}
    for tool, want in ANDROID_TOOLS.items():
        path = shutil.which(tool)
        version = subprocess.run([path, '--version'], capture_output=True, text=True).stdout.strip() if path else ''
        if version != want:
            raise Refused(f'{tool} on PATH is {version or "missing"} ({path}), not {want}')
        found[tool] = {'version': version, 'path': path}
    return found


def signing_preflight():
    """Both retained signing files must already exist (sign-demo.sh would otherwise create a new key): regular files of
    this user, mode 0600. Checked by metadata only (lstat); never opened or read, and never hashed."""
    found = {}
    for name in SIGNING:
        path = Path(os.environ.get('HOME', '/nonexistent')) / '.config/hiraia' / name
        try:
            info = os.lstat(path)
        except FileNotFoundError:
            raise Refused(f'{path} does not exist: sign-demo.sh would create a NEW signing key; restore the retained '
                          'one first') from None
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or stat.S_IMODE(info.st_mode) != 0o600:
            raise Refused(f'{path} must be a regular file of this user with mode 0600')
        found[name] = {'path': str(path), 'exists': True, 'mode': '0600', 'bytes': info.st_size,
                       'mtime': dt.datetime.fromtimestamp(info.st_mtime, dt.timezone.utc).isoformat()}
    return found


def build_env_check(tools):
    """In a subshell: sourcing ~/.config/hiraia/build-env.sh, as build-demo.sh does, must keep the pinned Node and
    pnpm first on PATH and add no NODE_PATH or TALA_DESKTOP_FIXTURE_WORKSPACE."""
    probe = ('source "$HOME/.config/hiraia/build-env.sh" >/dev/null 2>&1 || exit 97; printf "%s\\n" '
             '"$(command -v node)" "$(node --version)" "$(command -v pnpm)" "$(pnpm --version)" "${NODE_PATH-}" '
             '"${TALA_DESKTOP_FIXTURE_WORKSPACE-}" "${ANDROID_HOME-}"')
    result = subprocess.run(['bash', '-c', probe], capture_output=True, text=True, env=dict(os.environ))
    if result.returncode:
        raise Refused(f'Sourcing ~/.config/hiraia/build-env.sh failed (exit {result.returncode}); build-demo.sh would')
    node, node_version, pnpm, pnpm_version, node_path, fixture, sdk = (result.stdout.split('\n') + [''] * 7)[:7]
    after = {'node': {'version': node_version, 'path': node}, 'pnpm': {'version': pnpm_version, 'path': pnpm}}
    if after != tools:
        raise Refused(f'After sourcing build-env.sh the tools are {after}, not the pinned {tools}')
    if node_path or fixture:
        raise Refused('Sourcing build-env.sh sets NODE_PATH or TALA_DESKTOP_FIXTURE_WORKSPACE')
    return {**after, 'androidHome': sdk}


def sdk_tools(android_home):
    """apksigner and aapt2 from the build-env's SDK build tools (the ones sign-demo.sh signs with), found read-only."""
    tools = {name: Path(android_home or '/nonexistent') / BUILD_TOOLS / name for name in ('apksigner', 'aapt2')}
    for name, path in tools.items():
        if not (path.is_file() and os.access(path, os.X_OK)):
            raise Refused(f'No executable {name} at {path} (ANDROID_HOME from build-env.sh)')
    return tools


def in_build_env(argv):
    """Runs one SDK tool the way sign-demo.sh does: after sourcing build-env.sh, in a subshell."""
    return subprocess.run(['bash', '-c', 'source "$HOME/.config/hiraia/build-env.sh" >/dev/null 2>&1 || exit 97; '
                           'exec "$@"', 'sdk-tool', *map(str, argv)], capture_output=True, text=True,
                          env=dict(os.environ))


def apk_signer(tools, apk):
    """Signer certificate SHA-256 digest(s) and application identity read from an APK (apksigner verify --print-certs,
    aapt2 dump badging). Reads only the APK; no key material."""
    certs = in_build_env([tools['apksigner'], 'verify', '--print-certs', apk])
    found = sorted(set(re.findall(r'^Signer #\d+ certificate SHA-256 digest: ([0-9a-f]{64})$', certs.stdout, re.M)))
    if certs.returncode or not found:
        raise Refused(f'apksigner does not verify {apk} (exit {certs.returncode})')
    badging = in_build_env([tools['aapt2'], 'dump', 'badging', apk])
    package = re.search(r"^package: name='([^']*)' versionCode='([^']*)' versionName='([^']*)'", badging.stdout, re.M)
    if badging.returncode or not package:
        raise Refused(f'aapt2 cannot read the identity of {apk} (exit {badging.returncode})')
    return {'apk': str(apk), **digest(apk), 'certificateSha256': found,
            'package': package.group(1), 'versionCode': package.group(2), 'versionName': package.group(3)}


def android_outputs(projection, record):
    """Every file the build added must lie under a generated-output root of the recipe; returns their manifest
    (path, size, sha256 per file, capped per root, with a digest over all of them)."""
    listed, base = {f['path'] for f in record['files']}, Path(projection)
    roots = {r: {'files': 0, 'bytes': 0, 'entries': [], 'list': hashlib.sha256()} for r in ANDROID_OUTPUTS}
    modules, stray = [], []
    for top, dirs, names in os.walk(base):
        rel = Path(top).relative_to(base).as_posix()
        prefix = '' if rel == '.' else rel + '/'
        modules += [prefix + d for d in dirs if d == 'node_modules']
        links = [d for d in dirs if (Path(top) / d).is_symlink()]
        dirs[:] = sorted(d for d in dirs if d != 'node_modules' and d not in links)
        for name in sorted(names + links):
            path, item = prefix + name, Path(top) / name
            if path in listed:
                continue  # an original projected file, verified byte for byte
            root = next((r for r in ANDROID_OUTPUTS if path.startswith(r)), None)
            if root is None:
                stray.append(path)
                continue
            entry = ({'path': path, 'link': os.readlink(item)} if item.is_symlink() else {'path': path, **digest(item)})
            r = roots[root]
            r['files'] += 1
            r['bytes'] += entry.get('bytes', 0)
            r['list'].update(json.dumps(entry, sort_keys=True).encode() + b'\n')
            if len(r['entries']) < OUTPUT_ENTRIES_CAP:
                r['entries'].append(entry)
    if stray:
        raise Refused(f'The build added files outside the generated outputs: {", ".join(sorted(stray)[:5])}')
    return {'schema': 1, 'roots': {k: {'files': v['files'], 'bytes': v['bytes'], 'sha256OfEntries': v['list'].hexdigest(),
                                       'truncated': v['files'] > len(v['entries']), 'entries': v['entries']}
                                   for k, v in roots.items()},
            'nodeModules': {'folders': sorted(modules), 'boundBy': 'android-lock-record.json'}}


def build_apk(gate, root, a):
    """The standard Android demo, built from a byte-verified projection that installs the reviewed build-workspace
    lock (docs/tala/desktop/ANDROID-BUILD-WORKSPACE.md). The full clean checkout at the reviewed ref stays the gate's
    authority: verified first, again right before the build and again before the receipt. The package's own
    build-demo.sh runs unchanged inside the projection. The wrapper never reads a signing key."""
    if a.variant != 'demo':
        raise Refused('Only the standard demo builds from the Android projection: build-variant.sh (with-qvac, '
                      'standard-check) does not build the offline reader that build-demo.sh builds, and was never '
                      'proven in this projection, so it is out of scope')
    apk_name, manifest_name = 'tala.apk', 'tala-apk.json'
    # Before any script runs or any key is touched: the scripts write only to their fixed folder, so no other folder
    # is accepted, and that folder must be a real directory of this user (not a link planted in /tmp).
    if os.path.abspath(a.out) != str(APK_OUT):
        raise Refused(f'The build scripts always write to {APK_OUT}; --out cannot move them, so only {APK_OUT} is '
                      'accepted')
    out = APK_OUT
    if out.is_symlink() or (out.exists() and (not out.is_dir() or out.stat().st_uid != os.getuid())):
        raise Refused(f'{out} must be a directory of this user, not a link or another user\'s folder')
    gate.external(root, out)
    outputs = [out / apk_name, out / manifest_name]
    if any(p.exists() or p.is_symlink() for p in outputs):
        raise Refused(f'{out} still holds an earlier {apk_name} or {manifest_name}: move them away first, so the '
                      'receipt can only describe this build')
    # Nothing outside the projection may supply modules.
    for name in ('NODE_PATH', 'TALA_DESKTOP_FIXTURE_WORKSPACE'):
        if os.environ.get(name):
            raise Refused(f'{name} is set: nothing outside the projection may supply modules to the build')
    projection = Path(a.projection or Path(tempfile.gettempdir()) / f'tala-android-projection-{stamp()}').resolve()
    gate.external(root, projection)
    if projection.exists() or projection.is_symlink():
        raise Refused(f'{projection} exists: the projection always goes into a new folder')
    for parent in projection.parents:
        if (parent / 'node_modules').exists():
            raise Refused(f'{parent / "node_modules"} would be visible to the build from {projection}')
    tools = android_tools()
    signing_preflight()  # before anything runs: the retained key exists (existing-file preflight, metadata only)
    sdk = sdk_tools(build_env_check(tools)['androidHome'])
    expected_signer = Path(a.expected_signer_apk).resolve()
    if not expected_signer.is_file() or digest(expected_signer) != EXPECTED_SIGNER:
        raise Refused(f"{expected_signer} is not the published demo.1 APK ({EXPECTED_SIGNER['sha256']}, "
                      f"{EXPECTED_SIGNER['bytes']:,} bytes)")
    a.run_dir = new_run(gate, Path(a.evidence) / 'android-build' / f'{stamp()}-{a.variant}', root, projection)
    proof = gate.verify(root)  # 1. the gate's authority: the full clean checkout, exactly the reviewed remote ref
    commit = proof['commit']
    proof['tala'] = {'mode': 'android-build', 'variant': 'demo', 'script': ANDROID_SCRIPT, 'out': str(out),
                     'projection': str(projection), 'tools': tools}
    gate.write_json(a.run_dir / 'preflight.json', proof)
    record = export_android(root, commit, projection)
    verify_projection(projection, record)
    lock = next({'bytes': f['bytes'], 'sha256': f['sha256']} for f in record['files'] if f['path'] == 'pnpm-lock.yaml')
    if lock['sha256'] != ANDROID_LOCK_SHA256:
        raise Refused(f"The build-workspace lock is {lock['sha256']}, not the reviewed {ANDROID_LOCK_SHA256}")
    write_new(a.run_dir / 'android-projection.json', json_bytes(record))
    with open(a.run_dir / 'install.log', 'xb') as log:
        installed = subprocess.run([tools['pnpm']['path'], 'install', '--frozen-lockfile'], cwd=projection,
                                   env={**os.environ, 'CI': 'true'}, stdout=log, stderr=subprocess.STDOUT)
    if installed.returncode:
        raise Refused(f"CI=true pnpm install --frozen-lockfile exited with {installed.returncode} "
                      f"(see {a.run_dir / 'install.log'})")
    if digest(projection / 'pnpm-lock.yaml') != lock:
        raise Refused('The install changed pnpm-lock.yaml: the build-workspace lock must stay byte-identical')
    verify_projection(projection, record)  # nothing missing, changed or added outside node_modules
    # 2. Fresh, right before the build: the source, the retained key (metadata only) and the build environment.
    gate.write_json(a.run_dir / 'fresh-before-build.json', gate.verify(root, commit))
    gate.write_json(a.run_dir / 'android-signing-preflight.json',
                    {'schema': 1, 'check': PREFLIGHT_LABEL, 'signingFiles': signing_preflight(),
                     'buildEnv': build_env_check(tools),
                     'note': 'the signing files were never opened, read or hashed', 'at': now()})
    started = now()
    result = subprocess.run(['bash', str(projection / ANDROID_SCRIPT)], cwd=projection, env=dict(os.environ))
    if result.returncode:
        raise Refused(f'{ANDROID_SCRIPT} exited with {result.returncode}; no receipt')
    if not all(p.is_file() and not p.is_symlink() for p in outputs):
        raise Refused(f'The build did not leave {apk_name} and {manifest_name} in {out}')
    fields, apk_digest, manifest_digest = json.loads(outputs[1].read_text()), digest(outputs[0]), digest(outputs[1])
    if fields.get('sha256') != apk_digest['sha256'] or fields.get('bytes') != apk_digest['bytes']:
        raise Refused(f'{manifest_name} does not describe {apk_name}')
    verify_projection(projection, record, extras=False)  # every original projected file still matches, byte for byte
    write_new(a.run_dir / 'android-generated-outputs.json', json_bytes(android_outputs(projection, record)))
    # Signed like demo.1 and the expected identity, read from the APKs themselves (before the receipt counts).
    demo1, candidate = apk_signer(sdk, expected_signer), apk_signer(sdk, outputs[0])
    if {k: demo1[k] for k in ('bytes', 'sha256')} != EXPECTED_SIGNER:
        raise Refused('The expected-signer APK changed during the build')
    if candidate['certificateSha256'] != demo1['certificateSha256']:
        raise Refused(f"{apk_name} is signed with {candidate['certificateSha256']}, not demo.1's "
                      f"{demo1['certificateSha256']}")
    for key, want in CANDIDATE_IDENTITY.items():
        if candidate[key] != want or (key == 'package' and demo1[key] != want):
            raise Refused(f'The candidate {key} is {candidate[key]!r} (demo.1: {demo1[key]!r}), not {want!r}')
    if fields.get('version') != candidate['versionName'] or str(fields.get('versionCode')) != candidate['versionCode']:
        raise Refused(f'{manifest_name} does not match the identity read from {apk_name}')
    write_new(a.run_dir / 'android-signer-check.json', json_bytes({
        'schema': 1, 'demo1': demo1, 'candidate': candidate, 'tools': {k: str(v) for k, v in sdk.items()},
        'note': 'signer certificates compared by SHA-256 digest (apksigner verify --print-certs); no key material'}))
    if digest(projection / 'pnpm-lock.yaml') != lock:
        raise Refused('The build changed pnpm-lock.yaml')
    root_lock = subprocess.run(['git', '-C', str(root), 'cat-file', 'blob', f'{commit}:pnpm-lock.yaml'],
                               capture_output=True).stdout
    write_new(a.run_dir / 'android-lock-record.json', json_bytes({
        'schema': 1, 'install': 'CI=true pnpm install --frozen-lockfile', 'tools': tools,
        'buildWorkspaceLock': {'source': ANDROID_ROOT['pnpm-lock.yaml'], 'projected': 'pnpm-lock.yaml', **lock,
                               'byteIdenticalAfterInstallAndBuild': True},
        'installedLock': digest(projection / 'node_modules/.pnpm/lock.yaml')
        if (projection / 'node_modules/.pnpm/lock.yaml').is_file() else None,
        'rootLockNotUsed': {'path': 'pnpm-lock.yaml', **digest_bytes(root_lock)}}))
    # 3. Fresh again, before the receipt.
    gate.write_json(a.run_dir / 'fresh-before-receipt.json', gate.verify(root, commit))
    records = ('android-projection.json', 'android-lock-record.json', 'android-generated-outputs.json',
               'android-signing-preflight.json', 'android-signer-check.json', 'fresh-before-build.json',
               'fresh-before-receipt.json')
    gate.receipt(root, proof, a.run_dir / 'build-receipt.json',
                 [gate.artifact(p) for p in outputs] + [gate.artifact(a.run_dir / n) for n in records],
                 operation=f"tala-android-build demo version={fields.get('version')} sha256={apk_digest['sha256']}",
                 verification=f"projection tree {record['tree']} of {commit}; build-workspace lock "
                              f"{lock['sha256']} byte-identical after install and build (root lock "
                              f"{hashlib.sha256(root_lock).hexdigest()} not used); bash {ANDROID_SCRIPT} in the "
                              f"projection: exit 0 (started {started}); {apk_name} {apk_digest['sha256']}, "
                              f"{manifest_name} {manifest_digest['sha256']}; signer certificate SHA-256 "
                              f"{', '.join(candidate['certificateSha256'])} equals demo.1's; {candidate['package']} "
                              f"versionCode {candidate['versionCode']} versionName {candidate['versionName']}; key files: "
                              f"{PREFLIGHT_LABEL}; checkout clean and at its ref before the build and before this receipt")
    print(a.run_dir / 'build-receipt.json')


COMMANDS = {'preflight': preflight, 'project': project, 'verify-release': verify_release, 'health': health,
            'finish': finish, 'restore-check': restore_check, 'restore-receipt': restore_receipt,
            'rollback-check': rollback_check, 'rollback-receipt': rollback_receipt, 'export-projection': export_check,
            'check-projection': projection_check, 'build-apk': build_apk, 'publish-apk': publish_apk,
            'rollback-apk': rollback_apk}
QUIET = {'health'}  # polled by deploy.sh until healthy: no refusal record per attempt


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    sub = ap.add_subparsers(dest='command', required=True)

    def command(name, *options):
        p = sub.add_parser(name)
        for option in options:
            flags, kw = (option, {}) if isinstance(option, str) else option
            p.add_argument(flags, **({'required': True} | kw))
        return p

    command('preflight', '--tag', '--release', '--run', ('--previous', {'required': False, 'default': ''}))
    command('project', '--run', '--release')
    command('verify-release', '--run')
    command('health', '--run', '--file', ('--which', {'choices': ('new', 'previous')}))
    command('finish', '--run')
    command('restore-check', '--run', '--release')
    command('restore-receipt', '--run', '--release', ('--healthy', {'choices': ('0', '1')}))
    command('rollback-check', '--tag', '--release', '--recovery-receipt', '--run',
            ('--previous', {'required': False, 'default': ''}))
    command('rollback-receipt', '--run')
    command('export-projection', '--commit', '--dest', '--record')
    command('check-projection', '--dest', '--record')
    command('build-apk', ('--variant', {'choices': tuple(APK_VARIANTS)}),
            ('--out', {'required': False, 'default': '/tmp/tala-apk'}),
            ('--projection', {'required': False, 'default': ''}), '--expected-signer-apk',
            ('--evidence', {'required': False, 'default': '/var/lib/tala-release/receipts'}))
    places = (('--dest', {'required': False, 'default': '/var/www/tala-download'}),
              ('--retained', {'required': False, 'default': '/var/lib/tala-release/apk'}),
              ('--evidence', {'required': False, 'default': '/var/lib/tala-release/receipts'}),
              ('--base-url', {'required': False, 'default': 'https://tala.hiraia.org/download'}),
              '--expected-live-sha256')
    command('publish-apk', '--apk', '--manifest', '--build-receipt', *places)
    command('rollback-apk', '--recovery-receipt', *places)
    a = ap.parse_args(argv)
    a.run_dir, gate = None, None
    try:
        a.root = checkout_root()
        gate = load_gate(a.root)
        COMMANDS[a.command](gate, a.root, a)
    except Exception as error:  # fail closed: any doubt stops the operation (the gate never prints secret values)
        if a.run_dir and gate and a.command not in QUIET:
            try:
                gate.write_json(Path(a.run_dir) / f'refused-{a.command}-{stamp()}.json',
                                {'command': a.command, 'error': str(error), 'at': now()})
            except Exception:
                pass
        ap.exit(1, f'Check-in gate (Tala): {error}\n')


if __name__ == '__main__':
    main()
