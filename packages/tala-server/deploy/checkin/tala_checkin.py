#!/usr/bin/env python3
"""Tala's hooks into the shared check-in gate (deploy/checkin_gate.py, frozen v2). Fail-closed.

deploy.sh (web deploy and rollback) and the Android publication stage, switch, restart or publish nothing until the
gate has passed on a FULL clean release checkout: the repository this file is committed in, which must be exactly the
remote ref in HIRAIA_RELEASE_REF and match the owner-generated review in HIRAIA_CHECKIN_REVIEW. A copied script, a
sparse or dirty tree, a different gate, or evidence inside a checkout is refused. Rollback only returns to a retained
release or APK that a receipt validated and whose bytes still match that receipt: no build, no new source.

    python3 -I -B <checkout>/packages/tala-server/deploy/checkin/tala_checkin.py <command> ...

deploy.sh calls preflight, verify-tree, finish, restore-check, restore-receipt, rollback-check and rollback-receipt;
an operator runs publish-apk and rollback-apk. Every record is created exclusively, outside every checkout.
Stdlib only (Python 3.12, as on the host). Runbook: ../README.md, "Check-in gate".
"""
import argparse
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import types

GATE_SHA256 = 'eddf0a48f15dc02507e1a6d7a1d914f5d0b0bdd0321db0ca991b017c7ebda285'  # the shared frozen gate, v2
REPOSITORY = 'https://github.com/helloluis/hiraia'
HOOK = 'packages/tala-server/deploy/checkin/tala_checkin.py'
WEB_BUILD = 'packages/tala-web/.next'
TAG = re.compile(r'[A-Za-z0-9][A-Za-z0-9._-]{0,99}')
APK_PAIRS = {'tala.apk': 'tala-apk.json', 'tala-with-qvac.apk': 'tala-with-qvac-apk.json'}  # what nginx serves


class Refused(RuntimeError):
    pass


def now():
    return dt.datetime.now(dt.timezone.utc).isoformat()


def stamp():
    return dt.datetime.now(dt.timezone.utc).strftime('%Y%m%dT%H%M%S.%fZ')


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
    value = {'schema': 1, 'build': WEB_BUILD, 'buildId': (out / 'BUILD_ID').read_text().strip(), 'files': rows}
    return (json.dumps(value, indent=1, sort_keys=True) + '\n').encode()


def release_record(path):
    """Identity of a release directory: its path, source commit (when it is a Git tree) and its exact web build."""
    if not path:
        return None
    release = Path(path).resolve()
    head = subprocess.run(['git', '-C', str(release), 'rev-parse', 'HEAD'], capture_output=True)
    try:
        build = digest_bytes(web_build(release))
    except (Refused, OSError):
        build = None
    return {'path': str(release), 'commit': head.stdout.decode().strip() if head.returncode == 0 else None,
            'build': build}


def checked_tag(tag):
    if not TAG.fullmatch(tag):
        raise Refused('Bad tag name')
    return tag


def health_text(run, name):
    text = (run / name).read_text(errors='replace').strip() if (run / name).is_file() else ''
    if not text:
        raise Refused('No health response was recorded')
    return text[:300]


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
    a.run_dir = new_run(gate, a.run, root, release)
    proof = gate.verify(root, head)
    proof['tala'] = {'mode': 'deploy', 'tag': tag, 'checkout': str(root), 'release': str(release),
                     'previous': release_record(previous)}
    gate.write_json(a.run_dir / 'preflight.json', proof)
    print(proof['commit'])


def verify_tree(gate, root, a):
    a.run_dir, pre = load_run(a.run)
    release = Path(a.release).resolve()
    if pre['tala'].get('mode') != 'deploy' or str(release) != pre['tala']['release']:
        raise Refused('Not the release this run verified')
    proof = gate.verify(release, pre['commit'])
    if proof['tree'] != pre['tree']:
        raise Refused('The release tree is not the verified source')
    gate.write_json(a.run_dir / f'{a.phase}.json', proof)
    if a.phase == 'before-switch':
        write_new(a.run_dir / 'build-manifest.json', web_build(release))


def finish(gate, root, a):
    a.run_dir, pre = load_run(a.run)
    release, manifest = Path(pre['tala']['release']), a.run_dir / 'build-manifest.json'
    if web_build(release) != manifest.read_bytes():
        raise Refused('The web build changed after it was recorded')
    gate.receipt(release, pre, a.run_dir / 'receipt.json', [gate.artifact(manifest)],
                 operation=f"tala-web-deploy tag={pre['tala']['tag']} release={release}",
                 verification='GET /api/v1/health after the restart: ' + health_text(a.run_dir, 'health.json'))


def restore_check(gate, root, a):
    a.run_dir, pre = load_run(a.run)
    record = pre['tala'].get('previous')
    if not record or record['path'] != str(Path(a.release).resolve()) or not record['build']:
        raise Refused('Only the built release that was live at preflight can be put back')
    if release_record(a.release) != record:
        raise Refused('The previous release changed since preflight; it is not put back (recover by hand)')


def restore_receipt(gate, root, a):
    a.run_dir, pre = load_run(a.run)
    health = a.run_dir / 'restore-health.json'
    gate.write_json(a.run_dir / 'recovery.json', {
        'schema': 1, 'operation': 'tala-web-put-back', 'restored': pre['tala']['previous'],
        'abandoned': {'mode': pre['tala']['mode'], 'release': pre['tala']['release'], 'commit': pre['commit']},
        'healthy': a.healthy == '1', 'health': health.read_text(errors='replace')[:300] if health.is_file() else None,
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
    gate.clean(target)
    if gate.identity(target) != {'commit': validated.get('commit'), 'tree': validated.get('tree')}:
        raise Refused('The retained release is not the source its receipt validated')
    build = web_build(target)
    artifacts = validated.get('artifacts') or []
    if len(artifacts) != 1 or {k: artifacts[0].get(k) for k in ('bytes', 'sha256')} != digest_bytes(build):
        raise Refused('The retained web build is not byte-identical to the validated one')
    proof['tala'] = {'mode': 'rollback', 'tag': tag, 'checkout': str(root), 'release': str(target),
                     'previous': release_record(previous), 'recoveryReceipt': {'path': str(path), **digest(path)},
                     'target': {'commit': validated['commit'], 'tree': validated['tree']}}
    gate.write_json(a.run_dir / 'preflight.json', proof)
    write_new(a.run_dir / 'build-manifest.json', build)


def rollback_receipt(gate, root, a):
    a.run_dir, pre = load_run(a.run)
    tala, manifest = pre['tala'], a.run_dir / 'build-manifest.json'
    if tala.get('mode') != 'rollback' or web_build(tala['release']) != manifest.read_bytes():
        raise Refused('The retained web build changed during the rollback')
    gate.receipt(root, pre, a.run_dir / 'receipt.json', [gate.artifact(manifest)],
                 operation=f"tala-web-rollback tag={tala['tag']} release={tala['release']}",
                 verification=f"recovery receipt sha256 {tala['recoveryReceipt']['sha256']}; "
                              f"GET /api/v1/health after the restart: {health_text(a.run_dir, 'health.json')}")


# --- Android publication -------------------------------------------------------------------------------------------

def apk_names(apk, manifest):
    if APK_PAIRS.get(apk.name) != manifest.name:
        raise Refused('Publish tala.apk with tala-apk.json, or tala-with-qvac.apk with tala-with-qvac-apk.json')
    return apk.name, manifest.name


def put(src, dst):
    """Atomic replace; the file is already readable when it lands."""
    tmp = dst.with_name(f'.{dst.name}.tala-new')
    shutil.copyfile(src, tmp)
    with open(tmp, 'rb') as stream:
        os.fsync(stream.fileno())
    os.chmod(tmp, 0o644)
    os.replace(tmp, dst)


def retain(store, apk, manifest):
    """Immutable copy of one APK + manifest pair, named by both digests; an identical retry is accepted."""
    names = apk_names(apk, manifest)
    kept = Path(store).resolve() / f"{digest(apk)['sha256']}.{digest(manifest)['sha256']}"
    if kept.exists():
        if any(digest(kept / n) != digest(src) for n, src in zip(names, (apk, manifest))):
            raise Refused(f'Different bytes at an existing retained identity: {kept}')
        return kept
    kept.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    tmp = kept.with_name(f'.{kept.name}.new')
    tmp.mkdir(mode=0o700)
    for name, src in zip(names, (apk, manifest)):
        shutil.copyfile(src, tmp / name)
        os.chmod(tmp / name, 0o444)
    os.rename(tmp, kept)
    return kept


def go_live(gate, a, pair, names, operation, verification, proof):
    """Puts a retained pair live (APK first: the page reads the manifest), reads both back over credential-free HTTPS
    and writes the receipt. On any failure the pair that was live before is put back exactly, with a recovery record."""
    dest = Path(a.dest).resolve()
    live = [dest / n for n in names]
    before = retain(a.retained, *live) if all(p.is_file() for p in live) else None
    for name in names:
        put(pair / name, dest / name)
    try:
        token = pair.name.split('.')[0]
        artifacts = [gate.artifact(dest / name, f'{a.base_url}/{name}?sha256={token}') for name in names]
        gate.receipt(a.root, proof, a.run_dir / 'receipt.json', artifacts, operation=operation, verification=verification)
    except Exception as error:
        for name in names:
            if before:
                put(before / name, dest / name)
            else:
                (dest / name).unlink(missing_ok=True)
        gate.write_json(a.run_dir / 'recovery.json', {
            'schema': 1, 'operation': 'tala-android-put-back', 'restored': str(before) if before else None,
            'abandoned': str(pair), 'error': str(error), 'completedAt': now()})
        raise Refused(f'Not published ({error}); the files that were live before are back') from None


def publish_apk(gate, root, a):
    apk, manifest = Path(a.apk).resolve(), Path(a.manifest).resolve()
    names = apk_names(apk, manifest)
    a.run_dir = new_run(gate, Path(a.evidence) / 'android' / f'{stamp()}-publish', root)
    proof = gate.verify(root)  # the publishing tooling itself passes the gate
    path = Path(a.build_receipt).resolve()
    gate.external(root, path)
    built = json.loads(path.read_text())
    if not str(built.get('operation', '')).startswith('tala-android-build'):
        raise Refused('Not a build receipt of the Tala Android app (operation "tala-android-build ...")')
    remote = built.get('remote') or {}
    # Historic artifact: the APK's source commit must still be exactly its remote ref.
    source = gate.verify_ref(root, REPOSITORY, remote.get('ref'), built.get('commit'))
    recorded = {x.get('name'): x for x in built.get('artifacts') or []}
    for name, src in zip(names, (apk, manifest)):
        if {k: (recorded.get(name) or {}).get(k) for k in ('bytes', 'sha256')} != digest(src):
            raise Refused(f'{name} is not the file its build receipt recorded')
    fields, apk_digest = json.loads(manifest.read_text()), digest(apk)
    if (fields.get('file') != f'/download/{names[0]}' or fields.get('sha256') != apk_digest['sha256']
            or fields.get('bytes') != apk_digest['bytes']):
        raise Refused(f'{names[1]} does not describe {names[0]} (file, sha256, bytes)')
    proof['tala'] = {'mode': 'android-publish', 'checkout': str(root), 'buildReceipt': {'path': str(path), **digest(path)},
                     'source': source, 'version': fields.get('version'), 'versionCode': fields.get('versionCode')}
    gate.write_json(a.run_dir / 'preflight.json', proof)
    pair = retain(a.retained, apk, manifest)
    go_live(gate, a, pair, names,
            f"tala-android-publish {names[0]} version={fields.get('version')} sha256={apk_digest['sha256']}",
            f"build receipt sha256 {proof['tala']['buildReceipt']['sha256']} (source {source['commit']} on "
            f"{source['ref']}); retained at {pair}; HTTPS read-back of both files", proof)


def rollback_apk(gate, root, a):
    a.run_dir = new_run(gate, Path(a.evidence) / 'android' / f'{stamp()}-rollback', root)
    proof = gate.verify(root)
    path = Path(a.recovery_receipt).resolve()
    gate.external(root, path)
    validated = json.loads(path.read_text())
    if not str(validated.get('operation', '')).startswith(('tala-android-publish ', 'tala-android-rollback ')):
        raise Refused('The recovery receipt is not a validated Android publication')
    artifacts = validated.get('artifacts') or []
    names = tuple(x.get('name') for x in artifacts)
    if len(names) != 2 or APK_PAIRS.get(names[0]) != names[1]:
        raise Refused('The recovery receipt does not name one APK and its manifest')
    pair = Path(a.retained).resolve() / f"{artifacts[0].get('sha256')}.{artifacts[1].get('sha256')}"
    for x in artifacts:
        if not (pair / x['name']).is_file() or digest(pair / x['name']) != {k: x.get(k) for k in ('bytes', 'sha256')}:
            raise Refused('The retained pair is not byte-identical to its recovery receipt')
    proof['tala'] = {'mode': 'android-rollback', 'checkout': str(root), 'pair': str(pair),
                     'recoveryReceipt': {'path': str(path), **digest(path)}}
    gate.write_json(a.run_dir / 'preflight.json', proof)
    go_live(gate, a, pair, names, f"tala-android-rollback {names[0]} sha256={artifacts[0]['sha256']}",
            f"recovery receipt sha256 {proof['tala']['recoveryReceipt']['sha256']}; retained pair matches; "
            "HTTPS read-back of both files", proof)


COMMANDS = {'preflight': preflight, 'verify-tree': verify_tree, 'finish': finish, 'restore-check': restore_check,
            'restore-receipt': restore_receipt, 'rollback-check': rollback_check, 'rollback-receipt': rollback_receipt,
            'publish-apk': publish_apk, 'rollback-apk': rollback_apk}


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    sub = ap.add_subparsers(dest='command', required=True)
    p = sub.add_parser('preflight')
    p.add_argument('--tag', required=True)
    p.add_argument('--release', required=True)
    p.add_argument('--run', required=True)
    p.add_argument('--previous', default='')
    p = sub.add_parser('verify-tree')
    p.add_argument('--run', required=True)
    p.add_argument('--release', required=True)
    p.add_argument('--phase', choices=('before-build', 'before-switch'), required=True)
    sub.add_parser('finish').add_argument('--run', required=True)
    p = sub.add_parser('restore-check')
    p.add_argument('--run', required=True)
    p.add_argument('--release', required=True)
    p = sub.add_parser('restore-receipt')
    p.add_argument('--run', required=True)
    p.add_argument('--release', required=True)
    p.add_argument('--healthy', choices=('0', '1'), required=True)
    p = sub.add_parser('rollback-check')
    p.add_argument('--tag', required=True)
    p.add_argument('--release', required=True)
    p.add_argument('--recovery-receipt', required=True)
    p.add_argument('--run', required=True)
    p.add_argument('--previous', default='')
    sub.add_parser('rollback-receipt').add_argument('--run', required=True)
    for name in ('publish-apk', 'rollback-apk'):
        p = sub.add_parser(name)
        if name == 'publish-apk':
            p.add_argument('--apk', required=True)
            p.add_argument('--manifest', required=True)
            p.add_argument('--build-receipt', required=True)
        else:
            p.add_argument('--recovery-receipt', required=True)
        p.add_argument('--dest', default='/var/www/tala-download')
        p.add_argument('--retained', default='/var/lib/tala-release/apk')
        p.add_argument('--evidence', default='/var/lib/tala-release/receipts')
        p.add_argument('--base-url', default='https://tala.hiraia.org/download')
    a = ap.parse_args(argv)
    a.run_dir, gate = None, None
    try:
        a.root = checkout_root()
        gate = load_gate(a.root)
        COMMANDS[a.command](gate, a.root, a)
    except Exception as error:  # fail closed: any doubt stops the operation (the gate never prints secret values)
        if a.run_dir and gate:
            try:
                gate.write_json(Path(a.run_dir) / f'refused-{a.command}-{stamp()}.json',
                                {'command': a.command, 'error': str(error), 'at': now()})
            except Exception:
                pass
        ap.exit(1, f'Check-in gate (Tala): {error}\n')


if __name__ == '__main__':
    main()
