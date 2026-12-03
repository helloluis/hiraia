#!/usr/bin/env python3
"""Check the actual candidate archive, including obsolete-model exclusion and native pins."""
import hashlib
import json
from pathlib import Path
import sys
import zipfile

mobile = Path(__file__).resolve().parents[1]
pins = json.loads((mobile / 'src/voice/v05/bundled-integrity.json').read_text())
native = {
    'arm64-v8a': '417140158bcf02eaf67fb2947cc973b2e15e6cb199b968c335ac18c8514ef84b',
    'x86_64': '8d145fa0a3c10f0f01f17b6d732184c1d35f807d5654ef03b94c5b3d8c2bf58d',
}
with zipfile.ZipFile(sys.argv[1]) as apk:
    config = json.loads(apk.read('assets/app.config'))
    assert config['extra']['voiceBundled'] is True
    assert config['extra']['voiceAssetsOnDemand'] is False
    assert config['extra']['voiceReleaseCandidate'] is True
    assert config['version'] == '0.5.5' and config['android']['versionCode'] == 58
    assert config['updates']['enabled'] is False
    assert json.loads(apk.read('assets/v05/downloads.json')) == {}
    assert json.loads(apk.read('assets/v05/integrity.json')) == pins
    for file, sha in pins.items():
        assert hashlib.sha256(apk.read('assets/v05/' + file)).hexdigest() == sha, file
    recipes = json.loads((mobile / 'native/piper-plans/plans.json').read_text())
    plan_pins = {}
    for model, recipe in recipes.items():
        assert recipe['sourceSha256'] == pins[f'models/{model}/model.onnx']
        assert 0 < recipe['requiredContextFrames'] <= 64
        assert 0 < recipe['requiredVocoderContextFrames'] <= 16
        for stage, expected in recipe['plans'].items():
            entry = f'models/{model}/piper-v3-{stage}.plan'
            plan_pins[entry] = expected
            assert hashlib.sha256(apk.read('assets/v05/' + entry)).hexdigest() == expected
    assert json.loads(apk.read('assets/v05/plan-pins.json')) == plan_pins
    assert sorted('assets/v05/' + name for name in plan_pins) == sorted(n for n in apk.namelist() if n.endswith('.plan'))
    onnx = [n for n in apk.namelist() if n.endswith('.onnx')]
    assert sorted(onnx) == ['assets/v05/models/english-rc/model.onnx', 'assets/v05/models/filipino/model.onnx'], onnx
    for abi, sha in native.items():
        file = f'lib/{abi}/libonnxruntime.so'
        if file in apk.namelist():
            assert hashlib.sha256(apk.read(file)).hexdigest() == sha, file
    # The voices run in the QVAC worker: every packaged architecture needs the plugin's native
    # runner beside the ONNX Runtime library it loads.
    abis = sorted({n.split('/')[1] for n in apk.namelist() if n.startswith('lib/') and n.endswith('.so')})
    for abi in abis:
        runners = [n for n in apk.namelist() if n.startswith(f'lib/{abi}/libqvac-tts-piper-native.') and n.endswith('.so')]
        assert len(runners) == 1, (abi, runners)
        assert f'lib/{abi}/libonnxruntime.so' in apk.namelist(), abi
print('APK: exactly two accepted expanded-mini voices, matching frontend, no R0/download payload, pinned ONNX runtime, QVAC voice runner.')
