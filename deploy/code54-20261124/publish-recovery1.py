"""Publish only the accepted candidate, holding the shared lock through verification.

This is a single invocation with durable stage records. An interrupted transaction
must be reconciled, never replayed. Immutable objects remain available on rollback;
only this transaction's aliases and website activation are restored.
"""
from pathlib import Path
import datetime, fcntl, hashlib, json, subprocess, sys

T=Path('/data/hiraia/apk-recovery-20261123-229734b9');E=T/'publication-14'
A=T/'app-releases-16';W=Path('/home/b11/code/hiraia-apk-recovery-20261123')
D=Path(__file__).parent;PY='/home/b11/.venvs/hiraia-publish/bin/python'
REMOTE='/var/tmp/hiraia-code54-web-20261124/activate-origin-recovery1.py'
sys.path.insert(0,str(W/'deploy'));from app_artifacts import validate_pair
def read(p):return json.loads(p.read_text())
def sha(p):
    with p.open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()
release=read(A/'release.json');artifacts=validate_pair(release,A)
acceptance=read(A/'native-acceptance.json')
assert acceptance['status']=='passed' and acceptance['releaseManifestSha256']==sha(A/'release.json')
assert acceptance['gitCommit']==release['gitCommit'] and acceptance['sourceSha256']==release['sourceSha256']
for platform,item in artifacts.items():assert acceptance['artifacts'][platform]['sha256']==item['sha256']
assert read(T/'publication-authorization.json')['explicitApproval'] is True
assert read(E/'staged-web-verification.json')['status']=='PASS'
web_checks=read(E/'staged-web-checks.json')['checks']
assert web_checks['status']=='accepted-with-pre-existing-lint-errors'
assert web_checks['typecheck']==web_checks['build']==0
assert web_checks['lint']==1 and web_checks['lintComparison']['newDiagnostics']==0
assert read(E/'activation-preflight.json')['status']=='PASS'
payload=(E/'activation-payload.json').read_text()
expected=read(E/'expected-platform-releases.json')
assert json.loads(payload)['platforms']==expected['platforms']
assert all(item['publishedAt']==datetime.date.today().isoformat() for item in expected['platforms'].values())
previous=read(E/'transaction.json')
assert next(s for s in previous['stages'] if s['name']=='public-website')['status']=='failed'
assert all(next(s for s in previous['stages'] if s['name']==name)['status']=='passed' for name in ['rollback-website','rollback-aliases'])
assert read(E/'legacy-baseline-after-rollback.json')['requests']['/api/app/manifest']['appVersion']=='0.5.1-rc.2'
out=E/'recovery1-transaction.json';assert not out.exists(),'Inspect previous/uncertain recovery; no replay'
assert read(E/'published-platform-releases.json')==expected
lock=Path('/home/b11/.local/state/b11-deploy/hiraia.lock');lock.parent.mkdir(parents=True,exist_ok=True)
with lock.open('a') as held:
    fcntl.flock(held,fcntl.LOCK_EX|fcntl.LOCK_NB)
    receipt={'status':'running','at':datetime.datetime.now(datetime.timezone.utc).isoformat(),
             'owner':'229734b9-2752-4a18-bdf2-908173ecc103','releaseSha256':sha(A/'release.json'),
             'nativeAcceptanceSha256':sha(A/'native-acceptance.json'),
             'lock':str(lock),'stages':[],'productionWritesStarted':False,'previousTransaction':'transaction.json','reason':'Correct observed pre-existing ChromeOS legacy404 expectation; same accepted source/APKs/webbuild'}
    def save():out.write_text(json.dumps(receipt,indent=2)+'\n')
    def run(label,command,stdin=None):
        stage={'name':label,'startedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'status':'running'}
        receipt['stages'].append(stage);save();print('START',label,flush=True)
        with (E/('recovery1-'+label+'.log')).open('x') as log:
            result=subprocess.run(command,input=stdin,text=True,stdout=log,stderr=subprocess.STDOUT)
        stage.update(returncode=result.returncode,status='passed' if result.returncode==0 else 'failed',finishedAt=datetime.datetime.now(datetime.timezone.utc).isoformat());save()
        print(stage['status'].upper(),label,flush=True)
        assert result.returncode==0,label+' failed; inspect saved log'
    save()
    try:
        # Recheck the serving baseline and aliases under the same held lock.
        run('locked-origin-preflight',['sudo','ssh','b11-apps','python3',REMOTE,'check'],payload)
        run('locked-alias-preflight',[PY,str(D/'recovery1-aliases.py'),'check'])
        receipt['productionWritesStarted']=True;save()
        run('promote-aliases',[PY,str(D/'recovery1-aliases.py'),'promote'])
        assert read(E/'published-platform-releases.json')==expected,'Publisher output differs from checked website'
        # Public download bytes are verified before advertising them on the site.
        run('retained-public-apk-proof',[sys.executable,str(D/'verify-existing-public-recovery1.py')])
        run('activate-website',['sudo','ssh','b11-apps','python3',REMOTE,'execute'],payload)
        run('public-website',['node',str(D/'verify-web-recovery1.mjs'),'https://hiraia.org',str(E),'public-recovery1'])
        assert read(E/'public-downloads/receipt.json')['status']=='passed'
        assert read(E/'public-recovery1-web-verification.json')['status']=='PASS'
        receipt['status']='shipped and independently verified'
    except BaseException as error:
        receipt.update(status='failed; reconciliation or rollback required',error=repr(error));save()
        activation_failed=any(stage['name']=='activate-website' and stage['status']=='failed' for stage in receipt['stages'])
        if activation_failed:
            # SSH/remote failure is not proof of rollback. The remote may have
            # activated successfully or failed during its own rollback. Preserve
            # the immutable uploads/aliases and reconcile actual remote receipts,
            # source/build/manifest state before any further mutation or replay.
            receipt.update(status='website activation outcome requires reconciliation',
                           reconciliationRequired='Read remote activation.json/rollback.json plus actual live BUILD_ID/manifest under the Hiraia lock; do not replay publication or assume rollback')
            save()
        elif receipt['productionWritesStarted']:
            # The remote activator already rolls back its own activation failure.
            # If activation succeeded but later verification failed, restore it here.
            activated=any(s['name']=='activate-website' and s['status']=='passed' for s in receipt['stages'])
            rollback_known=True
            if activated:
                try:run('rollback-website',['sudo','ssh','b11-apps','python3',REMOTE,'rollback'])
                except BaseException as rollback_error:
                    receipt['websiteRollbackError']=repr(rollback_error);rollback_known=False;save()
            if rollback_known:
                try:run('rollback-aliases',[PY,str(D/'recovery1-aliases.py'),'rollback'])
                except BaseException as rollback_error:receipt['aliasRollbackError']=repr(rollback_error);save()
        raise
    finally:
        receipt['finishedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();save()
    print(json.dumps({'status':receipt['status'],'receipt':str(out),'urls':{k:v['url'] for k,v in expected['platforms'].items()}}),flush=True)
