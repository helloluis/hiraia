"""Continue after inspecting the inherited lint failure; preserve its actual status.

The default lint command is broken by the existing root parser configuration.
A separate run with project metadata supplied uses all original rules against
baseline and candidate. Require no fatal/new diagnostics before the build.
"""
from pathlib import Path
import datetime,hashlib,json,os,subprocess,shutil
s=Path('/var/tmp/hiraia-code54-web-20261124');p=s/'checks.json';old=json.loads(p.read_text())
assert old['status']=='failed' and old['typecheck']==0 and old['lint']==1
assert not (s/'checks-original.json').exists();shutil.copy2(p,s/'checks-original.json')
c=json.loads((s/'lint-comparison.json').read_text());assert c['status']=='no added diagnostics' and not c['additions'] and not c['candidate']['fatal'] and not c['baseline']['fatal']
env={**os.environ,'COREPACK_HOME':str(s/'.tools/corepack'),'PATH':str(s/'.tools/bin')+':'+os.environ['PATH'],'NEXT_TELEMETRY_DISABLED':'1','HIRAIA_DB_PATH':str(s/'fixture.db'),'NODE_OPTIONS':'--max-old-space-size=3072'}
assert subprocess.check_output(['pnpm','--version'],cwd=s,env=env,text=True).strip()=='9.15.9'
r={'status':'running','startedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'lint':1,'lintScope':'Original repository command fails; unchanged rules compared with only missing parser project metadata supplied','lintComparison':{'status':'no added diagnostics','sha256':hashlib.sha256((s/'lint-comparison.json').read_bytes()).hexdigest(),'baselineErrors':c['baseline']['errors'],'candidateErrors':c['candidate']['errors'],'newDiagnostics':0},'buildLint':'separate full baseline/candidate lint comparison; next build --no-lint avoids repeating inherited configuration failure'}
def save():p.write_text(json.dumps(r,indent=2)+'\n')
save()
try:
 for key,args,logname in [('typecheck',['type-check'],'typecheck-final.log'),('build',['build','--no-lint'],'build.log')]:
  with (s/logname).open('wb') as log:result=subprocess.run(['pnpm','--filter','@hiraia/web',*args],cwd=s,env=env,stdout=log,stderr=subprocess.STDOUT)
  r[key]=result.returncode;save();print(key,result.returncode,flush=True);assert result.returncode==0,key+' failed'
 r['status']='accepted-with-pre-existing-lint-errors'
except BaseException as error:r.update(status='failed',error=repr(error));raise
finally:r['finishedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();save()
