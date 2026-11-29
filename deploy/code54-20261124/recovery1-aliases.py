"""Reconcile/promote only the two known mutable aliases after the confirmed rollback.

Immutable APKs are never written here. The caller holds hiraia.lock throughout.
Every object is read and hashed before accepting either known old/new identity.
"""
from pathlib import Path
import datetime, hashlib, importlib.util, json, sys
import boto3
from botocore.config import Config

T = Path('/data/hiraia/apk-recovery-20261123-229734b9')
E = T / 'publication-14'
W = Path('/home/b11/code/hiraia-apk-recovery-20261123')
sys.path.insert(0, str(W / 'deploy'))
spec = importlib.util.spec_from_file_location('publisher', W / 'deploy/publish-release-assets.py')
pub = importlib.util.module_from_spec(spec); spec.loader.exec_module(pub)
mode = sys.argv[1]; assert mode in {'check', 'promote', 'rollback'}
out = E / ('recovery1-alias-' + mode + '.json'); assert not out.exists(), 'Reconcile existing outcome; no replay'
before = json.loads((E / 'alias-backup.json').read_text())['aliases']
candidate = json.loads((E / 'expected-platform-releases.json').read_text())['platforms']
release = json.loads((T / 'app-releases-16/release.json').read_text())
acceptance = json.loads((T / 'app-releases-16/native-acceptance.json').read_text())
assert acceptance['status'] == 'passed'
assert {x['key'] for x in before.values()} == {'models/hiraia.apk', 'models/hiraia-chromeos.apk'}
v = pub.load_env('/home/b11/code/hiraia/.env.cloudflare.local')
client = boto3.client('s3', endpoint_url=v['R2_ENDPOINT'], aws_access_key_id=v['R2_ACCESS_KEY_ID'],
    aws_secret_access_key=v['R2_SECRET_ACCESS_KEY'], region_name='auto',
    config=Config(connect_timeout=15, read_timeout=120, retries={'total_max_attempts': 1}))
record = {'status': 'running', 'at': datetime.datetime.now(datetime.timezone.utc).isoformat(),
          'mode': mode, 'immutableWrites': False, 'aliases': {}, 'attemptedWrites': []}
def save(): out.write_text(json.dumps(record, indent=2) + '\n')
def sha(path):
    with path.open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()
def read_object(key):
    response = client.get_object(Bucket=pub.BUCKET, Key=key)
    digest = hashlib.sha256(); size = 0
    try:
        for chunk in response['Body'].iter_chunks(1 << 20): digest.update(chunk); size += len(chunk)
    finally: response['Body'].close()
    return response, digest.hexdigest(), size
def old_headers(item):
    return {k: item['headers'][k] for k in ['ContentType', 'CacheControl', 'Metadata', 'ContentDisposition'] if k in item['headers']}
save()
try:
    observed = {}
    # Reconcile BOTH aliases before making any write.
    for platform, item in before.items():
        response, digest, size = read_object(item['key'])
        old = digest == item['sha256'] and size == item['bytes']
        new = digest == candidate[platform]['sha256'] and size == candidate[platform]['bytes']
        assert old or (mode == 'rollback' and new), ('Unexpected alias identity', platform)
        if old:
            for key, value in old_headers(item).items(): assert response.get(key) == value, (platform, key)
        observed[platform] = (response['ETag'], old)
        record['aliases'][platform] = {'beforeSha256': digest, 'bytes': size, 'etag': response['ETag'], 'old': old}
        save()
    if mode != 'check':
        for platform, item in before.items():
            etag, old = observed[platform]
            if mode == 'rollback' and old:
                record['aliases'][platform]['result'] = 'original bytes and headers already verified'; save(); continue
            if mode == 'promote':
                artifact = release['artifacts'][platform]
                path = T / 'app-releases-16' / artifact['path']
                assert sha(path) == artifact['sha256'] == candidate[platform]['sha256'] == acceptance['artifacts'][platform]['sha256']
                immutable = client.head_object(Bucket=pub.BUCKET, Key='models/' + artifact['filename'])
                assert immutable['ContentLength'] == artifact['bytes']
                assert immutable['Metadata']['sha256'] == artifact['sha256']
            else:
                path = E / item['path']; assert sha(path) == item['sha256']
            assert client.head_object(Bucket=pub.BUCKET, Key=item['key'])['ETag'] == etag, 'Alias changed since reconciliation'
            record['attemptedWrites'].append(item['key']); save()
            if mode == 'promote':
                pub.upload(client, item['key'], str(path), pub.ALIAS_TTL, artifact['sha256'])
                expected_size = artifact['bytes']
            else:
                with path.open('rb') as stream: client.upload_fileobj(stream, pub.BUCKET, item['key'], ExtraArgs=old_headers(item))
                response, digest, size = read_object(item['key'])
                assert digest == item['sha256'] and size == item['bytes']
                for key, value in old_headers(item).items(): assert response.get(key) == value
                expected_size = item['bytes']
            pub.purge(v, [f'{pub.PUBLIC}/{item["key"]}', f'https://hiraia.org/{item["key"]}'])
            pub.head_public(item['key'], expected_size)
            record['aliases'][platform]['result'] = 'read-back and public HEAD verified'; save()
    record['status'] = 'passed'
except BaseException as error:
    record.update(status='failed; inspect actual objects before continuation', error=repr(error)); raise
finally:
    record['finishedAt'] = datetime.datetime.now(datetime.timezone.utc).isoformat(); save()
print(json.dumps(record, indent=2))
