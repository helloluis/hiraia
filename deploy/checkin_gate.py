#!/usr/bin/env python3
"""Fail-closed source preservation gate. Does not commit, push or authorize deployment.

Only stdlib + Git are needed. Evidence belongs outside the release checkout.
See CHECKIN.md for operator review, immutable inputs and rollback requirements.
"""
import argparse
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import re
import shlex
import subprocess
import sys
import urllib.request
import urllib.parse


class GateError(RuntimeError):
    pass


def git(root, *args):
    result = subprocess.run(['git', '-C', str(root), *args], capture_output=True)
    if result.returncode:
        # Git diagnostics may contain credential-bearing remote URLs.
        raise GateError('Git operation failed: ' + args[0])
    return result.stdout.decode('utf-8', errors='strict').strip()


def now():
    return dt.datetime.now(dt.timezone.utc).isoformat()


def digest(path):
    h = hashlib.sha256()
    size = 0
    with Path(path).open('rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            size += len(chunk)
            h.update(chunk)
    return {'bytes': size, 'sha256': h.hexdigest()}


def write_json(path, value):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    # Evidence is append-only; an uncertain write must be reconciled, not replaced.
    with path.open('x') as stream:
        json.dump(value, stream, indent=2)
        stream.write('\n')


def external(root, path):
    path = Path(path).resolve()
    if Path(root).resolve() == path or Path(root).resolve() in path.parents:
        raise GateError('Review/operation receipts must be outside the source checkout')
    return path


def clean(root):
    if git(root, 'status', '--porcelain', '--untracked-files=all'):
        raise GateError('Dirty release tree. Preserve WIP and use an isolated committed release tree.')
    if git(root, 'ls-files', '-v').splitlines() and any(
            line[:1].islower() or line.startswith('S ') for line in git(root, 'ls-files', '-v').splitlines()):
        raise GateError('Hidden/skip-worktree source flags are not accepted; use a full release checkout.')


def identity(root):
    return {'commit': git(root, 'rev-parse', 'HEAD'), 'tree': git(root, 'rev-parse', 'HEAD^{tree}')}


def policy(root):
    p = Path(root) / 'deploy/checkin-policy.json'
    doc = json.loads(p.read_text())
    url = doc.get('repository', '')
    if not re.fullmatch(r'https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+', url):
        raise GateError('Policy must pin a credential-free canonical GitHub repository URL')
    return doc


def verify_ref(root, repository, ref, commit, *, fixture=False):
    if not re.fullmatch(r'[0-9a-f]{40}', commit):
        raise GateError('Expected full source commit SHA')
    if not ref or not ref.startswith(('refs/heads/', 'refs/tags/')) or any(c.isspace() for c in ref):
        raise GateError('Set HIRAIA_RELEASE_REF to the exact full remote branch or tag ref')
    if not fixture and not re.fullmatch(r'https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+', repository):
        raise GateError('Unapproved repository URL')
    git(root, 'check-ref-format', ref)
    rows = git(root, 'ls-remote', '--exit-code', repository, ref, ref + '^{}')
    refs = dict((name, sha) for sha, name in (row.split('\t') for row in rows.splitlines()))
    resolved = refs.get(ref + '^{}', refs.get(ref))
    if resolved != commit:
        raise GateError('Remote ref absent or source SHA mismatch; push the reviewed commit first')
    return {'repository': repository, 'ref': ref, 'commit': resolved, 'verifiedAt': now()}


# Deliberately narrow high-confidence patterns. Human rights/privacy review is ALSO
# required: a regex cannot prove absence of student records or licensed source copies.
SECRET = re.compile(rb'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|'
                    rb'\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{50,}|'
                    rb'AKIA[A-Z0-9]{16}|sk-(?:proj-)?[A-Za-z0-9_-]{40,})\b')
FORBIDDEN = re.compile(r'(^|/)(?:\.env(?:\..*)?|credentials\.json|id_rsa|id_ed25519)(?:$|/)|'
                       r'\.(?:jks|keystore|sqlite|db|safetensors|onnx|gguf|pt|pth)$', re.I)


def scan(root, base, staged=False):
    git(root, 'rev-parse', '--verify', base + '^{commit}')
    args = ['diff', '--name-only', '--diff-filter=ACMRT', '-z']
    args += ['--cached', base] if staged else [base, 'HEAD']
    names = [n for n in git(root, *args).split('\0') if n]
    found = []
    for name in names:
        if FORBIDDEN.search(name):
            raise GateError('Restricted file type/path in review: ' + name)
        spec = ':' + name if staged else 'HEAD:' + name
        size = int(git(root, 'cat-file', '-s', spec))
        if size > 10 * 1024 * 1024:
            raise GateError('Large ordinary Git blob; retain in durable artifact storage: ' + name)
        raw = subprocess.check_output(['git', '-C', str(root), 'show', spec])
        if SECRET.search(raw):
            raise GateError('Secret-like material in review (value withheld): ' + name)
        found.append({'path': name, 'bytes': size, 'sha256': hashlib.sha256(raw).hexdigest()})
    return found


def review(root, base, reviewer, tests, output, rights_reviewed, triggers_reviewed):
    external(root, output)
    clean(root)
    if not reviewer.strip() or not rights_reviewed or not triggers_reviewed or not tests:
        raise GateError('Named review, rights/privacy review, trigger inspection and tests are required')
    before = identity(root)
    files = scan(root, base)
    checks = []
    for command in tests:
        argv = shlex.split(command)
        if not argv:
            raise GateError('Empty test command')
        result = subprocess.run(argv, cwd=root, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        checks.append({'command': argv, 'exitCode': result.returncode,
                       'outputSha256': hashlib.sha256(result.stdout).hexdigest()})
        if result.returncode:
            raise GateError('Review test failed: ' + argv[0] + ' (output withheld; run the test directly)')
    clean(root)
    if identity(root) != before:
        raise GateError('Source changed during review')
    value = {'schema': 1, **before, 'base': git(root, 'rev-parse', base), 'reviewer': reviewer,
             'rightsPrivacyReviewed': True, 'workflowTriggersReviewed': True,
             'secretScan': 'passed', 'files': files, 'tests': checks, 'reviewedAt': now()}
    write_json(output, value)
    return value


def verify(root, expected_commit=None):
    root = Path(root).resolve()
    clean(root)
    current = identity(root)
    if expected_commit is not None and expected_commit != current['commit']:
        raise GateError('Artifact/build source does not match the release checkout')
    evidence = os.environ.get('HIRAIA_CHECKIN_REVIEW')
    if not evidence:
        raise GateError('Set HIRAIA_CHECKIN_REVIEW to the committed-source review receipt')
    reviewed = json.loads(external(root, evidence).read_text())
    if any(reviewed.get(k) != v for k, v in current.items()):
        raise GateError('Review receipt belongs to different source')
    if not all(reviewed.get(k) for k in ['reviewer', 'rightsPrivacyReviewed', 'workflowTriggersReviewed']):
        raise GateError('Review/rights/privacy/trigger evidence is incomplete')
    if reviewed.get('secretScan') != 'passed' or not reviewed.get('tests') or any(
            t.get('exitCode') != 0 or not t.get('outputSha256') for t in reviewed['tests']):
        raise GateError('Tests or secret checks did not pass')
    if scan(root, reviewed['base']) != reviewed.get('files'):
        raise GateError('Reviewed source file manifest mismatch')
    remote = verify_ref(root, policy(root)['repository'], os.environ.get('HIRAIA_RELEASE_REF'), current['commit'])
    return {'schema': 1, **current, 'remote': remote, 'review': digest(evidence),
            'buildId': os.environ.get('GITHUB_RUN_ID') or os.environ.get('HIRAIA_BUILD_ID'),
            'ciUrl': (os.environ.get('GITHUB_SERVER_URL', 'https://github.com') + '/' +
                      os.environ['GITHUB_REPOSITORY'] + '/actions/runs/' + os.environ['GITHUB_RUN_ID'])
                     if os.environ.get('GITHUB_RUN_ID') and os.environ.get('GITHUB_REPOSITORY') else None}


def artifact(path, url=None):
    value = {'name': Path(path).name, **digest(path), 'url': url, 'verification': 'local-hash'}
    if url:
        if not url.startswith('https://') or urllib.parse.urlparse(url).username:
            raise GateError('Artifact readback must use credential-free HTTPS')
        req = urllib.request.Request(url, headers={'User-Agent': 'Hiraia-Checkin/1.0'})
        with urllib.request.urlopen(req, timeout=60) as response:
            h, size = hashlib.sha256(), 0
            for chunk in iter(lambda: response.read(1024 * 1024), b''):
                h.update(chunk)
                size += len(chunk)
        if size != value['bytes'] or h.hexdigest() != value['sha256']:
            raise GateError('Retained artifact readback mismatch')
        value['verification'] = 'https-full-readback'
    return value


def receipt(root, preflight, output, artifacts, *, operation, verification):
    external(root, output)
    fresh = verify(root, preflight['commit'])
    if not artifacts or not operation or not verification:
        raise GateError('Receipt requires artifacts, operation and explicit verification evidence')
    write_json(output, {**fresh, 'preflight': preflight, 'completedAt': now(),
                        'operation': operation, 'verification': verification, 'artifacts': artifacts})


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--root', type=Path, default=Path(__file__).resolve().parents[1])
    sub = ap.add_subparsers(dest='command', required=True)
    s = sub.add_parser('scan')
    s.add_argument('--base', required=True)
    s.add_argument('--staged', action='store_true')
    r = sub.add_parser('review')
    r.add_argument('--base', required=True)
    r.add_argument('--reviewer', required=True)
    r.add_argument('--test', action='append', required=True)
    r.add_argument('--output', required=True)
    r.add_argument('--rights-reviewed', action='store_true')
    r.add_argument('--triggers-reviewed', action='store_true')
    v = sub.add_parser('verify')
    v.add_argument('--expected-commit')
    v.add_argument('--output')
    f = sub.add_parser('finish')
    f.add_argument('--preflight', type=Path, required=True)
    f.add_argument('--output', required=True)
    f.add_argument('--artifact', type=Path, action='append', required=True)
    f.add_argument('--operation', required=True)
    f.add_argument('--verification', required=True)
    a = ap.parse_args()
    try:
        if a.command == 'scan':
            print(json.dumps(scan(a.root, a.base, a.staged)))
        elif a.command == 'review':
            review(a.root, a.base, a.reviewer, a.test, a.output, a.rights_reviewed, a.triggers_reviewed)
        elif a.command == 'finish':
            receipt(a.root, json.loads(a.preflight.read_text()), a.output,
                    [artifact(p) for p in a.artifact], operation=a.operation, verification=a.verification)
        else:
            result = verify(a.root, a.expected_commit)
            if a.output:
                external(a.root, a.output)
                write_json(a.output, result)
            else:
                print(json.dumps(result))
    except (GateError, OSError, ValueError, KeyError) as error:
        ap.exit(1, 'Check-in gate: ' + str(error) + '\n')


if __name__ == '__main__':
    main()
