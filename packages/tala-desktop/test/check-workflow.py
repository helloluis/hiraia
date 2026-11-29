#!/usr/bin/env python3
"""Actual workflow schema/context lint plus injected regression controls.

Pass an installed/verified actionlint binary. This tool never downloads one, runs
a product workflow, or approves source rights/triggers. Shellcheck/pyflakes are
separate checks, deliberately outside this structural/context verification.
"""
import argparse
import hashlib
import json
import pathlib
import subprocess

ROOT = pathlib.Path(__file__).resolve().parents[3]
WORKFLOW = ROOT / '.github/workflows/tala-desktop.yml'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--actionlint', required=True, type=pathlib.Path)
    args = parser.parse_args()
    tool = args.actionlint.resolve(strict=True)
    version = subprocess.check_output([str(tool), '-version'], text=True).splitlines()[0]
    source = WORKFLOW.read_text()

    def lint(value):
        return subprocess.run([str(tool), '-no-color', '-shellcheck=', '-pyflakes=',
                               '-stdin-filename', str(WORKFLOW), '-'], input=value,
                              cwd=ROOT, text=True, capture_output=True, timeout=30)

    good = lint(source)
    if good.returncode:
        raise RuntimeError(good.stdout + good.stderr)
    marker = '  complete-set:\n'
    native, complete = source.split(marker, 1)
    field = '      HIRAIA_RELEASE_REF: ${{ github.ref }}'
    bad_field = '      INVALID_CONTEXT: ${{ runner.temp }}\n' + field
    controls = {
        'native job env rejects runner context': native.replace(field, bad_field, 1) + marker + complete,
        'complete-set job env rejects runner context': native + marker + complete.replace(field, bad_field, 1),
    }
    for name, value in controls.items():
        result = lint(value)
        if result.returncode == 0 or 'runner' not in result.stdout or '[expression]' not in result.stdout:
            raise RuntimeError(f'Negative control did not detect defect: {name}\n{result.stdout}{result.stderr}')
    print(json.dumps({'workflow': str(WORKFLOW.relative_to(ROOT)), 'workflowSha256': hashlib.sha256(source.encode()).hexdigest(),
                      'actionlint': version, 'actionlintSha256': hashlib.sha256(tool.read_bytes()).hexdigest(),
                      'validWorkflow': True, 'rejectedControls': list(controls),
                      'limits': 'Schema and expression contexts; no native run, shellcheck or pyflakes.'}, indent=2))


if __name__ == '__main__':
    main()
