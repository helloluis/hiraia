"""Derive website staging inputs from the measured signed pair; no publication."""
from pathlib import Path
import datetime, hashlib, json, shutil, sys

E = Path('/data/hiraia/apk-recovery-20261123-229734b9/publication-14')
W = Path('/home/b11/code/hiraia-code54-publication-20261124')
A = E.parent / 'app-releases-16'
sys.path.insert(0, '/home/b11/code/hiraia-apk-recovery-20261123/deploy')
from app_artifacts import validate_pair

release = json.loads((A / 'release.json').read_text())
artifacts = validate_pair(release, A)
target = E / 'web-input'
assert not target.exists(), 'Inspect existing staging input before retry'
assert not (E / 'expected-platform-releases.json').exists()
catalog = {'schema': 1, 'platforms': {}}
for platform, item in artifacts.items():
    assert item['versionCode'] == 54 and item['versionName'] == '0.5.1'
    entry = {k: item[k] for k in ('platform', 'versionCode', 'versionName', 'bytes', 'md5', 'sha256', 'runtime', 'signingCertSha256', 'abis')}
    entry.update(url=f'https://assets.hiraia.org/models/{item["filename"]}',
                 minSupportedVersionCode=1, publishedAt=datetime.date.today().isoformat())
    catalog['platforms'][platform] = entry
text = json.dumps(catalog, indent=2) + '\n'
(E / 'expected-platform-releases.json').write_text(text)
(W / 'packages/web/src/config/platform-releases.json').write_text(text)
before = json.loads((E / 'origin-before.json').read_text())
paths = ['src/config/platform-releases.json', 'src/config/platforms.ts', 'src/components/VoiceShowcase.tsx']
input_hashes = {}
for relative in paths:
    source = W / 'packages/web' / relative
    dest = target / relative
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, dest)
    input_hashes[relative] = hashlib.sha256(dest.read_bytes()).hexdigest()
payload = {'liveBuildId': before['buildId'],
           'liveHashes': {k: v['sha256'] for k, v in before['files'].items()},
           'inputHashes': input_hashes,
           'signedReleaseSha256': hashlib.sha256((A / 'release.json').read_bytes()).hexdigest()}
(target / 'input.json').write_text(json.dumps(payload, indent=2) + '\n')
print(json.dumps({'status': 'prepared; native acceptance and publication pending',
                  'input': str(target), 'platforms': catalog['platforms']}, indent=2))
