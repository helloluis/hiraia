#!/usr/bin/env python3
"""Desktop adapter for the shared source-preservation gate; no review is invented here."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'deploy'))
import checkin_gate as gate

BEGIN = 'HIRAIA-CHECKIN-REVIEW-BEGIN'
END = 'HIRAIA-CHECKIN-REVIEW-END'
FIXTURE_PATHS = ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', '.npmrc',
                 'tsconfig.base.json', 'patches', 'scripts/fix-qvac-win32.mjs', 'packages/brand',
                 'packages/tala-core', 'packages/tala-server', 'packages/tala-web',
                 'packages/tala-desktop']


def unused_external(root, path):
    path = gate.external(root, path)
    if path.exists() or path.is_symlink():
        raise gate.GateError('Evidence already exists; inspect the previous operation before retrying')
    return path


def prepare(root, operation, expected_commit=None):
    if not re.fullmatch(r'(build-(win32-x64|darwin-arm64|darwin-x64)|collect)', operation):
        raise gate.GateError('Unknown desktop operation')
    directory = os.environ.get('HIRAIA_CHECKIN_OUTPUT')
    if not directory:
        raise gate.GateError('Set HIRAIA_CHECKIN_OUTPUT to an external, per-operation evidence directory')
    output = gate.external(root, directory)
    preflight_path = unused_external(root, output / f'checkin-{operation}-preflight.json')
    receipt_path = unused_external(root, output / f'checkin-{operation}.json')
    preflight = gate.verify(root, expected_commit)
    preflight['operation'] = 'tala-desktop-' + operation
    gate.write_json(preflight_path, preflight)
    return dict(preflight, preflightPath=str(preflight_path), receiptPath=str(receipt_path))


def extract_tag_review(root, ref, expected_commit, destination):
    gate.clean(root)
    if not ref.startswith('refs/tags/'):
        raise gate.GateError('CI review must come from an annotated release tag')
    gate.git(root, 'check-ref-format', ref)
    if gate.git(root, 'cat-file', '-t', ref) != 'tag':
        raise gate.GateError('An annotated tag with explicit owner review is required')
    if gate.identity(root)['commit'] != expected_commit or gate.git(root, 'rev-parse', ref + '^{}') != expected_commit:
        raise gate.GateError('Tag and checkout source differ')
    repository = gate.policy(root)['repository']
    gate.verify_ref(root, repository, ref, expected_commit)
    remote_tag = gate.git(root, 'ls-remote', '--exit-code', repository, ref).split('\t')[0]
    if remote_tag != gate.git(root, 'rev-parse', ref):
        raise gate.GateError('Local tag annotation differs from the freshly read remote tag')
    annotation = gate.git(root, 'cat-file', 'tag', ref)
    lines = annotation.splitlines()
    if len(annotation) > 1024 * 1024 or lines.count(BEGIN) != 1 or lines.count(END) != 1:
        raise gate.GateError('Missing or ambiguous owner review markers in tag')
    start, end = lines.index(BEGIN), lines.index(END)
    if end <= start + 1:
        raise gate.GateError('Empty or reversed owner review markers')
    value = json.loads('\n'.join(lines[start + 1:end]))
    output = unused_external(root, destination)
    # Canonical UTF-8/LF bytes give every OS the same review digest. Text-mode
    # writes on Windows would otherwise turn LF into CRLF and break collection.
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open('xb') as stream:
        stream.write((json.dumps(value, indent=2) + '\n').encode('utf-8'))
    # Never set rights/triggers/reviewer/test fields. The common gate checks them,
    # the source/tree/file digests and the freshly fetched tag before any build.
    os.environ['HIRAIA_CHECKIN_REVIEW'] = str(output)
    os.environ['HIRAIA_RELEASE_REF'] = ref
    return gate.verify(root, expected_commit)


def create_fixture_workspace(root, destination, preflight):
    """Export Git bytes for the temporary web fixture, leaving full source intact.

    The full workspace has an unrelated pre-existing mobile lockfile mismatch.
    This snapshot uses the same root lock and the established Tala host folder set.
    No product is packaged or published from it; native tooling stays in root.
    """
    destination = unused_external(root, destination)
    destination.parent.mkdir(parents=True, exist_ok=True)
    # Some released Tala trees have no patches directory. Git archive rejects a
    # pathspec that matches nothing; omit only this optional host-folder input.
    paths = [name for name in FIXTURE_PATHS if name != 'patches' or
             gate.git(root, 'ls-tree', '--name-only', preflight['commit'], '--', name)]
    with tempfile.TemporaryDirectory(prefix='tala-fixture-export-', dir=destination.parent) as temporary:
        archive = Path(temporary) / 'source.zip'
        subprocess.run(['git', '-C', str(root), 'archive', '--format=zip',
                        '--output=' + str(archive), preflight['commit'], '--', *paths], check=True)
        content = Path(temporary) / 'content'
        content.mkdir()
        files = []
        with zipfile.ZipFile(archive) as zipped:
            for entry in zipped.infolist():
                target = content / entry.filename
                if content.resolve() not in target.resolve().parents or (entry.external_attr >> 16) & 0o170000 == 0o120000:
                    raise gate.GateError('Unsafe fixture export path or symlink')
                if entry.is_dir():
                    target.mkdir(parents=True, exist_ok=True)
                    continue
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(zipped.read(entry))
                files.append({'path': entry.filename, **gate.digest(target)})
        gate.write_json(content / 'tala-fixture-source.json', {
            'schema': 1, 'sourceCommit': preflight['commit'], 'sourceTree': preflight['tree'],
            'purpose': 'temporary isolated web/server test fixture only', 'files': files})
        os.rename(content, destination)
    return verify_fixture_workspace(root, destination)


def verify_fixture_workspace(root, directory):
    directory = gate.external(root, directory)
    value = json.loads((directory / 'tala-fixture-source.json').read_text())
    current = gate.identity(root)
    if value.get('sourceCommit') != current['commit'] or value.get('sourceTree') != current['tree']:
        raise gate.GateError('Fixture snapshot belongs to different source')
    # Reconstruct the expected file list and digests from Git, not from the
    # editable snapshot receipt. Blob IDs also bind deletions/additions in scope.
    rows = gate.git(root, 'ls-tree', '-rz', '--full-tree', 'HEAD', '--', *FIXTURE_PATHS).split('\0')
    expected = {}
    for row in filter(None, rows):
        meta, name = row.split('\t', 1)
        mode, kind, blob = meta.split(' ')
        if kind != 'blob' or mode not in ['100644', '100755']:
            raise gate.GateError('Fixture source must contain only regular files')
        expected[name] = blob
    if set(expected) != {f['path'] for f in value['files']} or len(expected) != len(value['files']):
        raise gate.GateError('Fixture source file list differs from Git')
    for item in value['files']:
        file = directory / item['path']
        if file.is_symlink() or not file.is_file() or directory not in file.resolve().parents:
            raise gate.GateError('Fixture file is missing or escapes the snapshot')
        raw = file.read_bytes()
        if {'bytes': len(raw), 'sha256': hashlib.sha256(raw).hexdigest()} != {k: item[k] for k in ['bytes', 'sha256']}:
            raise gate.GateError('Fixture file bytes changed: ' + item['path'])
        blob_hash = hashlib.sha1(b'blob ' + str(len(raw)).encode('ascii') + b'\0' + raw).hexdigest()
        if blob_hash != expected[item['path']]:
            raise gate.GateError('Fixture file differs from Git: ' + item['path'])
    for name in ['.env', '.env.local', '.env.production', '.env.production.local']:
        if (directory / 'packages/tala-web' / name).exists():
            raise gate.GateError('Environment file in isolated fixture')
    return {'sourceCommit': current['commit'], 'files': len(expected),
            'web': str(directory / 'packages/tala-web'),
            'tests': str(directory / 'packages/tala-desktop/test')}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    prepare_cmd = commands.add_parser('prepare')
    prepare_cmd.add_argument('--operation', required=True)
    prepare_cmd.add_argument('--expected-commit')
    verify_cmd = commands.add_parser('verify')
    verify_cmd.add_argument('--expected-commit')
    finish_cmd = commands.add_parser('finish')
    finish_cmd.add_argument('--preflight', required=True, type=Path)
    finish_cmd.add_argument('--output', required=True, type=Path)
    finish_cmd.add_argument('--artifact', action='append', required=True, type=Path)
    finish_cmd.add_argument('--verification', required=True)
    tag_cmd = commands.add_parser('tag-review')
    tag_cmd.add_argument('--ref', required=True)
    tag_cmd.add_argument('--expected-commit', required=True)
    tag_cmd.add_argument('--output', required=True, type=Path)
    fixture_cmd = commands.add_parser('fixture-workspace')
    fixture_cmd.add_argument('--output', required=True, type=Path)
    fixture_verify = commands.add_parser('fixture-verify')
    fixture_verify.add_argument('--source', required=True, type=Path)
    args = parser.parse_args()
    try:
        if args.command == 'prepare':
            result = prepare(ROOT, args.operation, args.expected_commit)
        elif args.command == 'verify':
            result = gate.verify(ROOT, args.expected_commit)
        elif args.command == 'finish':
            preflight = json.loads(gate.external(ROOT, args.preflight).read_text())
            gate.receipt(ROOT, preflight, args.output, [gate.artifact(f) for f in args.artifact],
                         operation=preflight['operation'], verification=args.verification)
            result = {'receipt': str(args.output)}
        elif args.command == 'tag-review':
            result = extract_tag_review(ROOT, args.ref, args.expected_commit, args.output)
        elif args.command == 'fixture-workspace':
            result = create_fixture_workspace(ROOT, args.output, gate.verify(ROOT))
        else:
            result = verify_fixture_workspace(ROOT, args.source)
        print(json.dumps(result))
    except (gate.GateError, OSError, ValueError, KeyError, subprocess.CalledProcessError) as error:
        parser.exit(1, 'Desktop check-in: ' + str(error) + '\n')


if __name__ == '__main__':
    main()
