"""Bind the checked website build to this exact signed pair, without activation."""
from pathlib import Path
import hashlib, json, subprocess

E=Path('/data/hiraia/apk-recovery-20261123-229734b9/publication-14')
W=Path('/home/b11/code/hiraia-code54-publication-20261124')
stage='/var/tmp/hiraia-code54-web-20261124'
before=json.loads((E/'origin-before.json').read_text())
expected=json.loads((E/'expected-platform-releases.json').read_text())['platforms']
out=E/'activation-payload.json';assert not out.exists(),'Inspect previous preparation; do not overwrite'
remote='''from pathlib import Path
import hashlib,json
root=Path('/var/tmp/hiraia-code54-web-20261124');web=root/'packages/web'
paths=['src/config/platform-releases.json','src/config/platforms.ts','src/components/VoiceShowcase.tsx']
result={'stagedBuildId':(web/'.next/BUILD_ID').read_text().strip(),
'stagedHashes':{n:hashlib.sha256((web/n).read_bytes()).hexdigest() for n in paths},
'checks':json.loads((root/'checks.json').read_text())}
assert result['checks']['status']=='accepted-with-pre-existing-lint-errors'
assert result['checks']['typecheck']==result['checks']['build']==0
assert result['checks']['lint']==1
comparison=json.loads((root/'lint-comparison.json').read_text())
assert result['checks']['lintComparison']['sha256']==hashlib.sha256((root/'lint-comparison.json').read_bytes()).hexdigest()
assert comparison['status']=='no added diagnostics' and not comparison['additions']
assert comparison['candidate']['fatal']==comparison['baseline']['fatal']==0
assert result['checks']['lintComparison']['newDiagnostics']==0
print(json.dumps(result))
'''
result=subprocess.run(['sudo','ssh','-o','BatchMode=yes','b11-apps','python3','-'],input=remote,text=True,capture_output=True,check=True)
checked=json.loads(result.stdout)
inputs=json.loads((E/'web-input/input.json').read_text())
assert checked['stagedHashes']==inputs['inputHashes']
payload={'before':before['files'],'liveBuildId':before['buildId'],
         'stagedBuildId':checked['stagedBuildId'],'stagedHashes':checked['stagedHashes'],
         'platforms':expected,'manifestBefore':before['manifest'],
         'otherManifestsBefore':before['otherManifests']}
out.write_text(json.dumps(payload,indent=2)+'\n')
(E/'staged-web-checks.json').write_text(json.dumps(checked,indent=2)+'\n')
print(json.dumps({'status':'prepared; activation pending','payload':str(out),
                  'payloadSha256':hashlib.sha256(out.read_bytes()).hexdigest(),
                  'stagedBuildId':checked['stagedBuildId']}))
