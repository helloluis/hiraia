"""Download both immutable public APKs, then inspect those exact downloaded bytes."""
from pathlib import Path
import datetime, hashlib, json, os, sys, urllib.request

E = Path(sys.argv[1]).resolve()
sys.path.insert(0, '/home/b11/code/hiraia-apk-recovery-20261123/deploy')
from app_artifacts import measure

catalog = json.loads((E / 'expected-platform-releases.json').read_text())['platforms']
destination = E / 'public-downloads'
assert not destination.exists(), 'Inspect existing/uncertain public download before retry'
destination.mkdir()
headers = {'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36'}
receipt = {'status': 'running', 'at': datetime.datetime.now(datetime.timezone.utc).isoformat(), 'platforms': {}}
def save():
    (destination / 'receipt.json').write_text(json.dumps(receipt, indent=2) + '\n')
save()
for platform, expected in catalog.items():
    path = destination / (platform + '.apk')
    partial = path.with_suffix('.part')
    request = urllib.request.Request(expected['url'], headers=headers)
    digest = hashlib.sha256()
    size = 0
    with urllib.request.urlopen(request, timeout=120) as response, partial.open('xb') as stream:
        assert response.status == 200 and response.geturl() == expected['url']
        assert int(response.headers['Content-Length']) == expected['bytes']
        assert response.headers.get('Accept-Ranges') == 'bytes'
        response_headers = {k: response.headers.get(k) for k in ['Content-Length', 'Content-Type', 'Accept-Ranges', 'Cache-Control', 'ETag']}
        while chunk := response.read(1 << 20):
            stream.write(chunk); digest.update(chunk); size += len(chunk)
        stream.flush(); os.fsync(stream.fileno())
    assert size == expected['bytes'] and digest.hexdigest() == expected['sha256']
    os.replace(partial, path)
    measured = measure(path, platform)
    for key, value in expected.items():
        if key in measured:
            assert measured[key] == value, (platform, key)
    ranged = urllib.request.Request(expected['url'], headers={**headers, 'Range': 'bytes=0-4095'})
    with urllib.request.urlopen(ranged, timeout=30) as response:
        assert response.status == 206
        assert response.headers['Content-Range'] == f'bytes 0-4095/{size}'
        with path.open('rb') as stream:
            assert response.read() == stream.read(4096)
    receipt['platforms'][platform] = {'status': 'passed', 'url': expected['url'], 'path': path.name,
                                      'measured': measured, 'headers': response_headers, 'range206ByteComparison': True}
    save()
    print(json.dumps({'platform': platform, 'sha256': measured['sha256'], 'bytes': size, 'status': 'passed'}), flush=True)
receipt['status'] = 'passed'
receipt['finishedAt'] = datetime.datetime.now(datetime.timezone.utc).isoformat()
save()
