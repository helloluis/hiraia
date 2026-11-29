#!/usr/bin/env python3
"""Receive an operator's review; never turn CI success into rights approval."""
import json
import os
from pathlib import Path
import checkin_gate as gate


def main():
    root = Path(__file__).resolve().parents[1]
    raw = os.environ.get('HIRAIA_CHECKIN_REVIEW_JSON', '')
    if not raw:
        raise gate.GateError('Native CI needs the owner-reviewed source receipt; dispatch with checkin-review')
    suffix = os.environ['GITHUB_RUN_ID'] + '-' + os.environ['GITHUB_RUN_ATTEMPT']
    for key, name in [('HIRAIA_CHECKIN_REVIEW', 'review'), ('HIRAIA_CHECKIN_PREFLIGHT', 'preflight'),
                      ('HIRAIA_CHECKIN_OUTPUT', 'build')]:
        os.environ[key] = str(Path(os.environ['RUNNER_TEMP']) / ('hiraia-' + name + '-' + suffix + '.json'))
        with open(os.environ['GITHUB_ENV'], 'a') as stream:
            stream.write(key + '=' + os.environ[key] + '\n')
    review_path = gate.external(root, os.environ['HIRAIA_CHECKIN_REVIEW'])
    gate.write_json(review_path, json.loads(raw))
    proof = gate.verify(root, os.environ['GITHUB_SHA'])
    gate.write_json(gate.external(root, os.environ['HIRAIA_CHECKIN_PREFLIGHT']), proof)


if __name__ == '__main__':
    main()
