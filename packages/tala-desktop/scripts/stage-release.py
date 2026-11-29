#!/usr/bin/env python3
"""Candidate filesystem publisher. No SSH, credentials, service changes or deploy.

The release owner runs this only at the approved artifact destination. stage writes
an immutable complete directory; promote verifies public HTTPS bytes and atomically
replaces one whole-set pointer. A failed verification leaves latest untouched.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import tempfile
import urllib.parse
import urllib.request
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
import checkin
gate = checkin.gate

REQUIRED = {('win32', 'x64'), ('darwin', 'arm64'), ('darwin', 'x64')}

def sha(data):
    return hashlib.sha256(data).hexdigest()

def validate(directory):
    metadata = directory / 'desktop-release.json'
    if metadata.is_symlink() or not metadata.is_file():
        raise ValueError('Not a regular release manifest')
    manifest = json.loads(metadata.read_text())
    commit, release = manifest['sourceCommit'], manifest['release']
    if not re.fullmatch(r'[0-9a-f]{40}', commit) or not re.fullmatch(r'tala-(?:v1-demo\.[0-9]+|desktop-preview-[A-Za-z0-9.-]+)', release):
        raise ValueError('Invalid release identity')
    artifacts = manifest['artifacts']
    if len(artifacts) != 3 or {(m['platform'], m['arch']) for m in artifacts} != REQUIRED:
        raise ValueError('Incomplete platform set')
    for m in artifacts:
        if m.get('sourceDirty') or any(m[k] != manifest[k] for k in ['sourceCommit', 'release', 'version', 'electron', 'hostedOrigin']):
            raise ValueError('Mixed or dirty source identity')
        if not re.fullmatch(r'Tala-[A-Za-z0-9.-]+\.(exe|dmg)', m['file']):
            raise ValueError('Invalid filename')
        file = directory / m['file']
        if file.is_symlink() or not file.is_file():
            raise ValueError('Not a regular installer')
        data = file.read_bytes()
        if len(data) != m['bytes'] or sha(data) != m['sha256']:
            raise ValueError('Installer digest/size mismatch')
    return manifest

def public_set_modes(directory, manifest):
    # Only validated publication files become world-readable. Source files and
    # unrelated destination files/ancestors are never chmodded.
    for name in ['desktop-release.json'] + [m['file'] for m in manifest['artifacts']]:
        (directory / name).chmod(0o644)
    directory.chmod(0o755)

def stage(source, root):
    manifest = validate(source)
    relative = Path(manifest['release']) / manifest['sourceCommit']
    target = root / relative
    # The caller supplies an existing parent (the approved download directory).
    # Preserve an existing root's permissions; only a newly created root is 0755.
    try:
        root.mkdir(mode=0o755)
    except FileExistsError:
        if not root.is_dir():
            raise ValueError('Publication root is not a directory')
    else:
        root.chmod(0o755)  # explicit: do not inherit a restrictive operator umask
    target.parent.mkdir(mode=0o755, exist_ok=True)
    if target.exists():
        existing = validate(target)
        if existing != manifest:
            raise ValueError('Immutable release already exists with different metadata')
        public_set_modes(target, existing)  # repair older 0700/0600 staging, bytes unchanged
        target.parent.chmod(0o755)  # only after the existing set's identity is verified
        return target  # exact, verified retry
    temporary = Path(tempfile.mkdtemp(prefix='.stage-', dir=target.parent))
    try:
        for name in ['desktop-release.json'] + [m['file'] for m in manifest['artifacts']]:
            shutil.copyfile(source / name, temporary / name)
        validate(temporary)
        public_set_modes(temporary, manifest)  # readable before the immutable rename
        target.parent.chmod(0o755)  # this tool owns the validated per-release directory
        os.rename(temporary, target)
    finally:
        if temporary.exists():
            shutil.rmtree(temporary)
    return target

def verify_https(url, expected_bytes, expected_sha):
    parsed = urllib.parse.urlsplit(url)
    if parsed.scheme != 'https' or parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise ValueError('Public artifact URL must be plain HTTPS')
    # Identify this read-back explicitly: the publication edge rejects urllib's
    # generic default agent. Keep normal TLS and all byte/digest checks intact.
    request = urllib.request.Request(url, headers={'User-Agent': 'tala-stage-release/1'})
    with urllib.request.urlopen(request, timeout=120) as response:
        if urllib.parse.urlsplit(response.url).scheme != 'https':
            raise ValueError('HTTPS downgraded')
        digest = hashlib.sha256()
        length = 0
        while block := response.read(1024 * 1024):
            length += len(block)
            if length > expected_bytes:
                raise ValueError('Public artifact too large')
            digest.update(block)
        if length != expected_bytes or digest.hexdigest() != expected_sha:
            raise ValueError('Public HTTPS read-back digest/size mismatch')

def promote(root, release_dir, base_url, expected_latest, verifier=verify_https, before_swap=None):
    root = root.resolve()
    directory = release_dir.resolve()
    relative = directory.relative_to(root)
    manifest = validate(directory)
    if relative != Path(manifest['release']) / manifest['sourceCommit']:
        raise ValueError('Unexpected immutable directory layout')
    url = urllib.parse.urlsplit(base_url)
    if url.scheme != 'https' or url.username or url.password or url.query or url.fragment:
        raise ValueError('Artifact base URL must be HTTPS without credentials/query/fragment')
    published = json.loads(json.dumps(manifest))
    for artifact in published['artifacts']:
        artifact['url'] = base_url.rstrip('/') + '/' + relative.as_posix() + '/' + artifact['file']
        verifier(artifact['url'], artifact['bytes'], artifact['sha256'])
    # The directory is already reachable; verify its immutable manifest as well.
    raw = (directory / 'desktop-release.json').read_bytes()
    verifier(base_url.rstrip('/') + '/' + relative.as_posix() + '/desktop-release.json', len(raw), sha(raw))
    published['status'] = 'released'
    published['manifestUrl'] = base_url.rstrip('/') + '/' + relative.as_posix() + '/desktop-release.json'
    latest = root / 'desktop-latest.json'
    lock = root / '.promotion-lock'
    lock.mkdir()  # competing operators fail closed; no last-writer-wins overwrite
    temporary = None
    try:
        actual = sha(latest.read_bytes()) if latest.exists() else 'absent'
        if actual != expected_latest:
            raise ValueError('Latest changed since review; inspect before retrying')
        if before_swap:
            before_swap()  # source refs still preserved after HTTPS, before pointer mutation
        fd, filename = tempfile.mkstemp(prefix='.latest-', dir=root)
        temporary = Path(filename)
        with os.fdopen(fd, 'w') as stream:
            json.dump(published, stream, indent=2)
            stream.write('\n')
            stream.flush()
            os.fchmod(stream.fileno(), 0o644)  # readers can open it as soon as replace succeeds
            os.fsync(stream.fileno())
        os.replace(temporary, latest)
        return published
    finally:
        if temporary and temporary.exists():
            temporary.unlink()
        lock.rmdir()

def guarded_operation(tool_root, args):
    """CLI boundary: reviewed current tool source AND independently retained artifact source.

    stage/promote above remain testable filesystem primitives. Operational callers
    must enter here; the old standalone copied-script deployment is unsupported.
    """
    receipt = checkin.unused_external(tool_root, args.receipt)
    intent = checkin.unused_external(tool_root, receipt.with_suffix(receipt.suffix + '.preflight.json'))
    gate.external(tool_root, args.root)
    gate.external(tool_root, args.source)
    preflight = gate.verify(tool_root)
    manifest = validate(args.source)
    repository = gate.policy(tool_root)['repository']
    def retained_source():
        if validate(args.source) != manifest:
            raise gate.GateError('Immutable artifact source changed during publication')
        return gate.verify_ref(tool_root, repository, 'refs/tags/' + manifest['release'], manifest['sourceCommit'])
    artifact_source = retained_source()
    gate.write_json(intent, {**preflight, 'operation': 'tala-desktop-' + args.command,
                            'artifactSource': artifact_source,
                            'manifest': gate.artifact(args.source / 'desktop-release.json')})
    checks = []
    def readback(url, length, digest):
        verify_https(url, length, digest)
        checks.append({'url': url, 'bytes': length, 'sha256': digest,
                       'method': 'stage-release.verify_https: full TLS-verified HTTPS body'})
    def before_swap():
        gate.verify(tool_root, preflight['commit'])
        retained_source()
    if args.command == 'stage':
        directory = stage(args.source, args.root)
        result = {'directory': str(directory), 'release': manifest['release'], 'sourceCommit': manifest['sourceCommit']}
    else:
        value = promote(args.root, args.source, args.base_url, args.expected_latest_sha256, readback, before_swap)
        directory = args.source
        result = {'release': value['release'], 'sourceCommit': value['sourceCommit']}
    artifact_source = retained_source()
    artifacts = [gate.artifact(directory / name) for name in
                 ['desktop-release.json'] + [m['file'] for m in manifest['artifacts']]]
    if args.command == 'promote':
        artifacts.append(gate.artifact(args.root / 'desktop-latest.json'))
    gate.receipt(tool_root, preflight, receipt, artifacts, operation='tala-desktop-' + args.command,
                 verification={'artifactSource': artifact_source, 'httpsReadbacks': checks,
                               'method': 'validated local complete set; ' + ('four full HTTPS readbacks and atomic CAS pointer' if checks else 'immutable staging only'),
                               'limits': 'Does not authorize release, repeat native tests, or verify the public latest pointer response. HTTPS evidence comes from the existing publisher; no second generic urllib readback.'})
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest='command', required=True)
    for name in ['stage', 'promote']:
        cmd = sub.add_parser(name)
        cmd.add_argument('source', type=Path)
        cmd.add_argument('root', type=Path)
        cmd.add_argument('--receipt', required=True, type=Path, help='new append-only receipt outside the full reviewed tool checkout')
        if name == 'promote':
            cmd.add_argument('--base-url', required=True)
            cmd.add_argument('--expected-latest-sha256', required=True)
    args = parser.parse_args()
    try:
        print(json.dumps(guarded_operation(checkin.ROOT, args)))
    except (gate.GateError, OSError, ValueError, KeyError) as error:
        parser.exit(1, 'Desktop publication: ' + str(error) + '\n')


if __name__ == '__main__':
    main()
