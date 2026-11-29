#!/usr/bin/env python3
"""Publish release assets to Cloudflare R2 — the origin the phones and the website read.

Since 2026-09-06 the model files and the APK are served from the R2 bucket `hiraia-assets`
behind the custom domain https://assets.hiraia.org (Cloudflare edge). The VPS keeps only
307 redirects for the legacy URLs (deploy/nginx/hiraia.org.conf) — copying a file into
/var/www/hiraia-models/ no longer publishes anything. THIS script is the publish step.

Student APKs are published as one complete Android + ChromeOS build:
  --release build/app-releases/<timestamp>/release.json --output <new-candidate.json>
Both signatures, versions, ABIs, runtimes and hashes are verified before any upload.
Both immutable destination keys are checked for collisions before writing either.
The website catalog is emitted only after both files pass read-back and public HEAD.
Each platform has its own legacy alias; no platform can replace the other's APK.
For a model/vector file (`--asset FILE`): upload under models/<basename> as immutable,
read-back-verified. Filenames are versioned by convention (see packages/mobile/src/config/
model.ts REMOTE_ASSETS) — NEVER reuse a filename for different bytes.

Credentials come from an env file that is gitignored and lives at the main checkout's root
(/Users/luis/Code/hiraia/.env.cloudflare.local on Luis's Mac — never commit it):
  R2_ENDPOINT=https://<account>.r2.cloudflarestorage.com
  R2_ACCESS_KEY_ID=...            R2_SECRET_ACCESS_KEY=...
  CLOUDFLARE_ACCOUNT_ID=...       CLOUDFLARE_API_TOKEN=...   (optional: enables the purge of
                                  the mutable alias; the zone id is looked up by name, or set
                                  CF_ZONE_ID to skip the lookup)
Same file the image-pack publisher uses (packages/mobile/scripts/publish-image-packs.py).
`--check` only authenticates and lists what is in models/ (read-only) — run it first.

  python3 -m venv ~/.venvs/hiraia-publish && ~/.venvs/hiraia-publish/bin/pip install boto3
  ~/.venvs/hiraia-publish/bin/python deploy/publish-release-assets.py \
      --env-file /private/path/.env.cloudflare.local \
      --release build/app-releases/<timestamp>/release.json --output build/candidate-platforms.json
  ~/.venvs/hiraia-publish/bin/python deploy/publish-release-assets.py \
      --env-file ... --asset deploy/models/labse.Q4_K_M.gguf
"""
import argparse
import datetime as dt
import glob
import hashlib
import json
import os
import re
import subprocess
import sys
import urllib.request
from pathlib import Path
from app_artifacts import PLATFORMS, validate_pair
import checkin_gate

BUCKET = 'hiraia-assets'
PUBLIC = 'https://assets.hiraia.org'
IMMUTABLE = 'public, max-age=31536000, immutable'
# 5 minutes, not 4 hours. The alias is a MUTABLE pointer for legacy links and QR codes, so
# its whole staleness window is however long the edge caches it. Purging after each release
# would fix that, but the purge is best-effort and has silently failed on three consecutive
# releases (the API token carries Zone:Read but not Zone:Cache Purge, so purge_cache returns
# 401 while the zone lookup succeeds -- see cf_purge_hint below). A short TTL needs no
# Cloudflare permission at all and caps the exposure at minutes instead of hours. The
# versioned key is still immutable and is what download.ts and the in-app manifest point at,
# so this only governs how fast an old QR code catches up.
ALIAS_TTL = 'public, max-age=300'


def load_env(path):
    v = {}
    for line in open(path):
        k, sep, x = line.partition('=')
        if sep and not k.strip().startswith('#'):
            v[k.strip()] = x.strip().strip('"').strip("'")
    for k in ('R2_ENDPOINT', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'):
        if not v.get(k):
            sys.exit(f'!! {k} missing from {path}')
    return v


def digests(path):
    sha, md5, n = hashlib.sha256(), hashlib.md5(), 0
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            sha.update(chunk); md5.update(chunk); n += len(chunk)
    return n, sha.hexdigest(), md5.hexdigest()


def apk_filename(version_name):
    if not re.fullmatch(r'(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)', version_name):
        raise ValueError(f'Expected a release version such as 0.3.3, got {version_name!r}')
    return 'hiraia-v' + version_name.replace('.', 'p') + '.apk'


def apk_version(path):
    aapts = sorted(glob.glob(os.path.expanduser('~/Library/Android/sdk/build-tools/*/aapt')))
    if not aapts:
        sys.exit('!! aapt not found — cannot read APK version')
    result = subprocess.run([aapts[-1], 'dump', 'badging', path], capture_output=True, text=True, check=True)
    code = re.search(r"versionCode='([0-9]+)'", result.stdout)
    name = re.search(r"versionName='([^']+)'", result.stdout)
    if not code or not name:
        sys.exit('!! versionCode/versionName missing from APK')
    apk_filename(name[1])  # Reject malformed versions before any upload.
    return int(code[1]), name[1]


def upload(s3, key, path, cache_control, sha256):
    with open(path, 'rb') as f:
        s3.upload_fileobj(
            f, BUCKET, key,
            ExtraArgs={'ContentType': 'application/octet-stream', 'CacheControl': cache_control,
                       'Metadata': {'sha256': sha256}},
        )
    # Read back and re-hash: the only proof the bytes in the bucket are the bytes on disk.
    body = s3.get_object(Bucket=BUCKET, Key=key)['Body']
    h = hashlib.sha256()
    for chunk in body.iter_chunks(1 << 20):
        h.update(chunk)
    if h.hexdigest() != sha256:
        sys.exit(f'!! read-back sha256 mismatch for {key} — NOT published correctly')
    print(f'   uploaded + read-back verified  {key}')


def head_public(key, bytes_expected, strict=True):
    req = urllib.request.Request(f'{PUBLIC}/{key}', method='HEAD')
    with urllib.request.urlopen(req, timeout=30) as r:
        length = int(r.headers.get('Content-Length', '0'))
        ranges = r.headers.get('Accept-Ranges', '')
    ok = length == bytes_expected and ranges == 'bytes'
    print(f'   {"ok" if ok else "!!"} HEAD {PUBLIC}/{key} → {length} bytes, Accept-Ranges: {ranges or "(none)"}')
    if not ok and strict:
        sys.exit('!! public HEAD does not match the upload (edge cache? wrong key?)')
    if not ok:
        print('   Alias edge cache is still serving the previous release; use the verified versioned URL.')
    return ok


def cf_api(v, path, body=None):
    token = v.get('CLOUDFLARE_API_TOKEN') or v.get('CF_API_TOKEN')
    req = urllib.request.Request(
        f'https://api.cloudflare.com/client/v4{path}',
        data=json.dumps(body).encode() if body is not None else None,
        method='POST' if body is not None else 'GET',
        headers={'Authorization': f'Bearer {token}', 'Content-Type': 'application/json'},
    )
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read())


def zone_id(v, zone_name='hiraia.org'):
    if v.get('CF_ZONE_ID'):
        return v['CF_ZONE_ID']
    try:
        res = cf_api(v, f'/zones?name={zone_name}')
        zones = res.get('result') or []
        return zones[0]['id'] if zones else None
    except Exception as e:  # noqa: BLE001 — purge is best-effort, publishing is not
        print(f'   (zone lookup failed: {e})')
        return None


def cf_purge_hint():
    """Say exactly what is wrong and how to fix it, rather than 'it expires within 4 h'."""
    print('   FIX: the API token can read zones but cannot purge cache. In the Cloudflare')
    print('        dashboard -> My Profile -> API Tokens, edit the token used here and add')
    print('        permission  Zone > Cache Purge > Purge  for zone hiraia.org.')
    print('        Verify with:  curl -sX POST -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" \\')
    print('          -H "Content-Type: application/json" --data \'{"purge_everything":false,'
          '"files":["https://assets.hiraia.org/models/hiraia.apk"]}\' \\')
    print('          https://api.cloudflare.com/client/v4/zones/$CF_ZONE_ID/purge_cache')
    print('        Until then the alias self-heals in ALIAS_TTL (5 min); the versioned key,')
    print('        which download.ts and the manifest point at, is unaffected.')


def purge(v, urls):
    if not (v.get('CLOUDFLARE_API_TOKEN') or v.get('CF_API_TOKEN')):
        print('   (no CLOUDFLARE_API_TOKEN — alias edge cache not purged; it expires within 4 h)')
        return
    zid = zone_id(v)
    if not zid:
        print('   (no zone id — alias edge cache not purged; it expires within 4 h)')
        return
    try:
        res = cf_api(v, f'/zones/{zid}/purge_cache', {'files': urls})
        if res.get('success'):
            print(f"   purge ok: {', '.join(urls)}")
        else:
            print(f"   purge FAILED: {json.dumps(res.get('errors'))[:160]}")
            cf_purge_hint()
    except Exception as e:  # noqa: BLE001
        print(f'   (purge request failed: {e})')
        cf_purge_hint()


def check(s3):
    print(f'== {BUCKET}: authenticated. models/ contains:')
    resp = s3.list_objects_v2(Bucket=BUCKET, Prefix='models/', MaxKeys=200)
    for o in resp.get('Contents', []):
        if not o['Key'].startswith('models/images/'):
            print(f"   {o['Size']:>13,d}  {o['LastModified']:%Y-%m-%d %H:%M}  {o['Key']}")
    imgs = sum(1 for o in resp.get('Contents', []) if o['Key'].startswith('models/images/'))
    print(f'   (+ {imgs} objects under models/images/{" — truncated listing" if resp.get("IsTruncated") else ""})')


def ensure_immutable(s3, key, sha):
    from botocore.exceptions import ClientError
    try:
        existing = s3.head_object(Bucket=BUCKET, Key=key)
    except ClientError as error:
        if str(error.response.get('Error', {}).get('Code')) not in ('404', 'NoSuchKey', 'NotFound'):
            raise
    else:
        if existing.get('Metadata', {}).get('sha256') != sha:
            raise ValueError(f'{key} already exists with different bytes — a new release version is required')


def publish_pair(s3, v, manifest_path, output, no_alias=False):
    if output.exists():
        raise ValueError('Candidate already exists; use a new --output path')
    manifest = json.loads(manifest_path.read_text())
    artifacts = validate_pair(manifest, manifest_path.parent)
    # Check EVERY immutable destination before uploading either platform.
    for item in artifacts.values():
        ensure_immutable(s3, f'models/{item["filename"]}', item['sha256'])
    releases = {}
    for platform, item in artifacts.items():
        key = f'models/{item["filename"]}'
        path = str(manifest_path.parent / item['path'])
        upload(s3, key, path, IMMUTABLE, item['sha256'])
        head_public(key, item['bytes'])
        releases[platform] = {k: item[k] for k in ('platform', 'versionCode', 'versionName', 'bytes', 'md5', 'sha256',
                                                   'runtime', 'signingCertSha256', 'abis')}
        releases[platform].update(url=f'{PUBLIC}/{key}', minSupportedVersionCode=1,
                                  publishedAt=dt.date.today().isoformat())
    if not no_alias:
        for platform, item in artifacts.items():
            key = 'models/' + PLATFORMS[platform]['alias']
            upload(s3, key, str(manifest_path.parent / item['path']), ALIAS_TTL, item['sha256'])
            purge(v, [f'{PUBLIC}/{key}', f'https://hiraia.org/{key}'])
            head_public(key, item['bytes'], strict=False)
    # No current site metadata is changed on a partial upload or a failed read-back.
    output.write_text(json.dumps({'schema': 1, 'platforms': releases}, indent=2) + '\n')
    print(f'Verified BOTH platforms. Candidate website config: {output}')
    print('Review and copy to packages/web/src/config/platform-releases.json before deploying.')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--env-file', required=True)
    ap.add_argument('--apk', help='signed APK to publish (versioned key + hiraia.apk alias)')
    ap.add_argument('--release', type=Path, help='complete release.json produced by pnpm apk (both platforms)')
    ap.add_argument('--output', type=Path, help='new platform-releases.json candidate after both uploads verify')
    ap.add_argument('--asset', action='append', default=[], help='model/vector file → models/<basename> (immutable)')
    ap.add_argument('--no-alias', action='store_true', help='do not touch models/hiraia.apk')
    ap.add_argument('--check', action='store_true', help='authenticate and list models/ only (read-only)')
    a = ap.parse_args()
    if a.apk:
        ap.error('Student releases now require BOTH platforms: use --release <release.json> --output <candidate.json>')
    if a.release and not a.output:
        ap.error('--release requires --output for the measured platform catalog')
    if not a.check and not a.release and not a.asset:
        ap.error('nothing to publish: give --release and/or --asset (or --check)')
    if a.release:
        if a.output.exists():
            ap.error('--output already exists')
        validate_pair(json.loads(a.release.read_text()), a.release.parent)
    checked_in = None
    if not a.check:
        root = Path(__file__).resolve().parents[1]
        manifest = json.loads(a.release.read_text()) if a.release else None
        checked_in = checkin_gate.verify(root, manifest['gitCommit'] if manifest else None)
        if not checked_in.get('buildId'):
            ap.error('Set HIRAIA_BUILD_ID for this publication')
        receipt_path = os.environ.get('HIRAIA_CHECKIN_OUTPUT')
        if not receipt_path or checkin_gate.external(root, receipt_path).exists():
            ap.error('HIRAIA_CHECKIN_OUTPUT must name a new external publication receipt')
        if a.asset:
            retained = os.environ.get('HIRAIA_ARTIFACT_MANIFEST')
            if not retained:
                ap.error('Asset publication requires HIRAIA_ARTIFACT_MANIFEST with source and pinned artifacts')
            records = json.loads(Path(retained).read_text())
            if records.get('sourceCommit') != checked_in['commit']:
                ap.error('Asset manifest source does not match reviewed checkout')
            for asset_path in a.asset:
                item = next((x for x in records.get('artifacts', []) if x.get('name') == Path(asset_path).name), None)
                measured = checkin_gate.digest(asset_path)
                if not item or any(item.get(k) != v for k, v in measured.items()) or not item.get('retainedAt'):
                    ap.error('Asset manifest is missing retained location or exact hash/size')
    v = load_env(a.env_file)
    import boto3  # in the publish venv (see header)
    s3 = boto3.client('s3', endpoint_url=v['R2_ENDPOINT'], aws_access_key_id=v['R2_ACCESS_KEY_ID'],
                      aws_secret_access_key=v['R2_SECRET_ACCESS_KEY'], region_name='auto')
    if a.check:
        check(s3)
        return
    if a.release:
        publish_pair(s3, v, a.release, a.output, a.no_alias)

    for path in a.asset:
        key = f'models/{os.path.basename(path)}'
        n, sha, _ = digests(path)
        print(f'== asset {path} ({n} bytes)')
        ensure_immutable(s3, key, sha)
        upload(s3, key, path, IMMUTABLE, sha)
        head_public(key, n)

    published = []
    if a.release:
        for item in manifest['artifacts'].values():
            published.append({**checkin_gate.artifact(a.release.parent / item['path']),
                              'url': PUBLIC + '/models/' + item['filename'],
                              'verification': 'publisher S3 full readback and public HEAD'})
    for asset_path in a.asset:
        published.append({**checkin_gate.artifact(asset_path),
                          'url': PUBLIC + '/models/' + Path(asset_path).name,
                          'verification': 'publisher S3 full readback and public HEAD'})
    checkin_gate.receipt(root, checked_in, receipt_path, published,
                        operation='publish-release-assets', verification='Existing publisher readbacks passed')


if __name__ == '__main__':
    main()
