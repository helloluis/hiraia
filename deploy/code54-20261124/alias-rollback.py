"""Restore only this transaction's mutable aliases while holding hiraia.lock.

No immutable artifact is deleted. A changed third-party alias fails closed. Existing
saved headers and complete APK bytes are restored and independently read back.
"""
from pathlib import Path
import datetime, hashlib, importlib.util, json, sys
import boto3
from botocore.config import Config

E = Path('/data/hiraia/apk-recovery-20261123-229734b9/publication-14')
W = Path('/home/b11/code/hiraia-apk-recovery-20261123')
sys.path.insert(0, str(W / 'deploy'))
spec = importlib.util.spec_from_file_location('publisher', W / 'deploy/publish-release-assets.py')
pub = importlib.util.module_from_spec(spec); spec.loader.exec_module(pub)
v = pub.load_env('/home/b11/code/hiraia/.env.cloudflare.local')
client = boto3.client('s3', endpoint_url=v['R2_ENDPOINT'], aws_access_key_id=v['R2_ACCESS_KEY_ID'],
                      aws_secret_access_key=v['R2_SECRET_ACCESS_KEY'], region_name='auto',
                      config=Config(connect_timeout=15, read_timeout=120, retries={'total_max_attempts': 1}))
before = json.loads((E / 'alias-backup.json').read_text())['aliases']
candidate = json.loads((E / 'expected-platform-releases.json').read_text())['platforms']
assert sys.argv[1] in {'check-before', 'rollback'}
output = E / ('alias-preflight.json' if sys.argv[1] == 'check-before' else 'alias-rollback.json')
assert not output.exists(), 'Reconcile previous result before any alias action'
result = {'at': datetime.datetime.now(datetime.timezone.utc).isoformat(), 'mode': sys.argv[1], 'aliases': {}}
for platform, item in before.items():
    current = client.head_object(Bucket=pub.BUCKET, Key=item['key'])
    if sys.argv[1] == 'check-before':
        assert current['ETag'] == item['headers']['ETag']
        assert current['ContentLength'] == item['bytes']
        assert current.get('Metadata', {}) == item['headers']['Metadata']
        result['aliases'][platform] = 'unchanged from verified backup'
        continue
    if current['ETag'] == item['headers']['ETag']:
        result['aliases'][platform] = 'original alias unchanged'
        continue
    assert current.get('Metadata', {}).get('sha256') == candidate[platform]['sha256'], 'Unexpected alias writer; inspect before any rollback'
    assert current['ContentLength'] == candidate[platform]['bytes']
    original = E / item['path']
    with original.open('rb') as stream:
        assert hashlib.file_digest(stream, 'sha256').hexdigest() == item['sha256']
    extra = {k: item['headers'][k] for k in ['ContentType', 'CacheControl', 'Metadata', 'ContentDisposition'] if k in item['headers']}
    # Check again immediately before replacing the pointer; shared deploy lock
    # serializes all supported writers throughout this operation.
    assert client.head_object(Bucket=pub.BUCKET, Key=item['key'])['ETag'] == current['ETag']
    with original.open('rb') as stream:
        client.upload_fileobj(stream, pub.BUCKET, item['key'], ExtraArgs=extra)
    response = client.get_object(Bucket=pub.BUCKET, Key=item['key'])
    digest = hashlib.sha256(); size = 0
    for chunk in response['Body'].iter_chunks(1 << 20):
        digest.update(chunk); size += len(chunk)
    response['Body'].close()
    assert digest.hexdigest() == item['sha256'] and size == item['bytes']
    for k, expected in extra.items():
        assert response[k] == expected
    pub.purge(v, [f'{pub.PUBLIC}/{item["key"]}', f'https://hiraia.org/{item["key"]}'])
    result['aliases'][platform] = 'restored and read-back verified'
result['status'] = 'passed'
output.write_text(json.dumps(result, indent=2) + '\n')
print(json.dumps(result, indent=2))
