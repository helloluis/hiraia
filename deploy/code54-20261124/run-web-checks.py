"""Run only the isolated staged web checks, recording every exit code."""
from pathlib import Path
import datetime, json, os, subprocess

S=Path('/var/tmp/hiraia-code54-web-20261124');out=S/'checks.json'
assert S.is_dir() and not out.exists(),'Inspect any previous check result before rerunning'
env={**os.environ,'COREPACK_HOME':str(S/'.tools/corepack'),
     'PATH':str(S/'.tools/bin')+':'+os.environ['PATH'],
     'NEXT_TELEMETRY_DISABLED':'1','HIRAIA_DB_PATH':str(S/'fixture.db'),
     'NODE_OPTIONS':'--max-old-space-size=3072'}
assert subprocess.check_output(['pnpm','--version'],cwd=S,env=env,text=True).strip()=='9.15.9'
receipt={'status':'running','startedAt':datetime.datetime.now(datetime.timezone.utc).isoformat()}
def save():out.write_text(json.dumps(receipt,indent=2)+'\n')
save()
try:
    for key,command in [('typecheck','type-check'),('lint','lint'),('build','build')]:
        with (S/(command+'.log')).open('wb') as log:
            result=subprocess.run(['pnpm','--filter','@hiraia/web',command],cwd=S,env=env,stdout=log,stderr=subprocess.STDOUT)
        receipt[key]=result.returncode;save();print(key,result.returncode,flush=True)
        assert result.returncode==0,command+' failed; inspect saved log'
    receipt['status']='passed'
except BaseException as error:
    receipt.update(status='failed',error=repr(error));raise
finally:
    receipt['finishedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();save()
