"""Run only on b11-apps while the owning process holds b11-dev's hiraia.lock.

Science code54 Android + ChromeOS metadata, install copy and voice availability text.
No dependency installation, DB mutation, launcher/guard changes or ingress changes.
The full prior .next tree remains intact for rollback. Both builds retain the other
build's hashed static files so already-open browser pages keep working.
"""
import datetime, hashlib, importlib.util, json, os, pathlib, shutil, subprocess, sys, time, urllib.request

BASE = pathlib.Path('/root/hiraia/packages/web')
STAGE = pathlib.Path('/var/tmp/hiraia-code54-web-20261124/packages/web')
BACKUP = pathlib.Path('/var/backups/hiraia-publications/science-code54-20261124-recovery1')
READY = BASE / '.next-code54-ready-20261124-recovery1'
CONFIGS = ['src/config/platform-releases.json', 'src/config/platforms.ts', 'src/components/VoiceShowcase.tsx']
sha = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()

def guard():
    spec = importlib.util.spec_from_file_location('guard', '/usr/local/libexec/hiraia-migration-runtime.py')
    g = importlib.util.module_from_spec(spec); spec.loader.exec_module(g)
    entry = g.validate_documents('web', g.read_json(g.CONFIG), g.read_json(g.MARKER))
    assert g.digest(g.SCRIPTS['web'])[0] == entry['script_sha256']

def manifest(query=''):
    for attempt in range(10):
        try:
            with urllib.request.urlopen('http://127.0.0.1:3005/api/app/manifest'+query, timeout=5) as r:
                return json.load(r)
        except Exception:
            if attempt == 9: raise
            time.sleep(1)

def restart():
    subprocess.run(['systemctl', 'restart', 'ovh-hiraia-web.service'], check=True, timeout=45)

def merge_static(source, target):
    for p in source.rglob('*'):
        if not p.is_file(): continue
        q = target / p.relative_to(source)
        if q.exists(): assert sha(p) == sha(q), 'Hashed asset collision: ' + str(q)
        else:
            q.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(p, q)

def replace_config(relative, source):
    target=BASE/relative
    temp=target.with_name(target.name+'.code54-tmp')
    shutil.copy2(source, temp); os.replace(temp, target)

def rollback():
    guard()
    assert (BACKUP/'activation-started.json').exists()
    if (BACKUP/'previous-next').exists():
        if (BASE/'.next').exists():
            merge_static(BASE/'.next/static', BACKUP/'previous-next/static')
            assert not (BACKUP/'rolled-back-code54-next').exists(), 'Inspect uncertain rollback before retry'
            os.replace(BASE/'.next', BACKUP/'rolled-back-code54-next')
        os.replace(BACKUP/'previous-next', BASE/'.next')
    for p in CONFIGS: replace_config(p,BACKUP/p)
    restart()
    expected=json.loads((BACKUP/'manifest-before.json').read_text())
    assert manifest()==expected
    for query, expected in json.loads((BACKUP/'other-manifests-before.json').read_text()).items():
        assert manifest(query)==expected
    result={'status':'ROLLED_BACK','backup':str(BACKUP),'at':datetime.datetime.now(datetime.timezone.utc).isoformat()}
    (BACKUP/'rollback.json').write_text(json.dumps(result,indent=2)); return result

assert sys.argv[1] in {'check','execute','rollback'}, 'Unknown activation mode'
if sys.argv[1] == 'rollback':
    print(json.dumps(rollback())); sys.exit()

payload=json.load(sys.stdin)
guard()
assert not BACKUP.exists(), 'Backup exists: inspect prior/uncertain transaction; do not replay'
assert not READY.exists(), 'Prepared directory exists: inspect before retry'
assert BACKUP.parent.is_dir(), 'Expected publication backup parent is missing'
assert BASE.stat().st_dev == BACKUP.parent.stat().st_dev, 'Atomic build swap requires the backup on the same filesystem'
for p, record in payload['before'].items():
    assert sha(BASE/p)==record['sha256'], 'Live file changed: '+p
assert (BASE/'.next/BUILD_ID').read_text().strip()==payload['liveBuildId']
assert (STAGE/'.next/BUILD_ID').read_text().strip()==payload['stagedBuildId']
for p, expected in payload['stagedHashes'].items():
    assert sha(STAGE/p)==expected,'Staged file changed: '+p
for p in STAGE.joinpath('public').rglob('*'):
    if p.is_file(): assert sha(p)==sha(BASE/p.relative_to(STAGE)), 'Public asset drift'
old=json.loads((BASE/'src/config/platform-releases.json').read_text())
new=json.loads((STAGE/'src/config/platform-releases.json').read_text())
assert set(new['platforms'])=={'android','chromeos'}
assert new['platforms']==payload['platforms']
for name, item in new['platforms'].items():
    assert item['platform']==name and item['versionCode']==54 and item['versionName']=='0.5.1'
# Every source/public path outside the three reviewed changes must stay identical.
for tree in ['src','public']:
    live_files={str(p.relative_to(BASE)) for p in (BASE/tree).rglob('*') if p.is_file()}
    staged_files={str(p.relative_to(STAGE)) for p in (STAGE/tree).rglob('*') if p.is_file()}
    assert live_files==staged_files, 'Source/public inventory drift'
    for relative in live_files-set(CONFIGS):
        assert sha(BASE/relative)==sha(STAGE/relative), 'Unrelated web drift: '+relative
before=manifest(); assert before==payload['manifestBefore']
other_before={query:manifest(query) for query in ['?platform=chromeos','?app=tala']}
assert other_before==payload['otherManifestsBefore']
if sys.argv[1] == 'check':
    print(json.dumps({'status':'PASS','guard':'PASS','liveHashesVerified':len(payload['before']),
                      'stagedHashesVerified':len(payload['stagedHashes']),'productionWrites':False}))
    sys.exit()
BACKUP.mkdir(parents=True)
(BACKUP/'payload.json').write_text(json.dumps(payload,indent=2))
(BACKUP/'manifest-before.json').write_text(json.dumps(before,indent=2))
(BACKUP/'other-manifests-before.json').write_text(json.dumps(other_before,indent=2))
for p in CONFIGS:
    dest=BACKUP/p; dest.parent.mkdir(parents=True,exist_ok=True); shutil.copy2(BASE/p,dest)
# Source and all public content are backed up independently of the intact old build.
subprocess.run(['tar','-czf',str(BACKUP/'web-source-public-before.tar.gz'),
                '-C',str(BASE),'src','public','package.json','next.config.js'],check=True)
shutil.copytree(STAGE/'.next',READY,ignore=shutil.ignore_patterns('cache'))
merge_static(BASE/'.next/static', READY/'static')
(BACKUP/'activation-started.json').write_text(json.dumps({'at':datetime.datetime.now(datetime.timezone.utc).isoformat()}))
try:
    for p in CONFIGS: replace_config(p,STAGE/p)
    os.replace(BASE/'.next',BACKUP/'previous-next')
    os.replace(READY,BASE/'.next')
    restart()
    actual=manifest()
    assert actual['app']==payload['platforms']['android']
    with urllib.request.urlopen('http://127.0.0.1:3005/api/app/manifest?platform=chromeos',timeout=5) as response:
        chromeos=json.load(response)
    assert chromeos['app']==payload['platforms']['chromeos']
    assert manifest('?app=tala')==other_before['?app=tala']
    for k in actual:
        if k not in ['app','platform']: assert chromeos[k]==actual[k]
    for k in before:
        if k!='app': assert actual[k]==before[k]
    for p in ['src/config/windows-release.json','src/config/tala-download.json','src/config/asset-updates.json']:
        assert sha(BASE/p)==payload['before'][p]['sha256']
    result={'status':'PASS','backup':str(BACKUP),'buildId':payload['stagedBuildId'],
            'platforms':payload['platforms'],'service':'ovh-hiraia-web.service',
            'oldStaticAssetsRetained':True,'publicFilesUnchanged':True,
            'at':datetime.datetime.now(datetime.timezone.utc).isoformat()}
    (BACKUP/'activation.json').write_text(json.dumps(result,indent=2)); print(json.dumps(result))
except Exception:
    rollback(); raise
