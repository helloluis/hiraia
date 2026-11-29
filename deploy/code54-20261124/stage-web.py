"""Prepare an isolated copy of the current production website on b11-apps.

Run once, with a reviewed input directory containing the three changed files and
input.json. This never writes live files or starts/restarts a production service.
"""
from pathlib import Path
import hashlib,json,os,shutil,subprocess,sys

LIVE=Path('/root/hiraia')
ST=Path('/var/tmp/hiraia-code54-web-20261124')
IN=Path(sys.argv[1]).resolve()
CONFIGS=['src/config/platform-releases.json','src/config/platforms.ts','src/components/VoiceShowcase.tsx']
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
payload=json.loads((IN/'input.json').read_text())
assert not ST.exists(),'Inspect existing/uncertain stage before another attempt'
assert (LIVE/'packages/web/.next/BUILD_ID').read_text().strip()==payload['liveBuildId']
for path,expected in payload['liveHashes'].items():assert sha(LIVE/'packages/web'/path)==expected,path
for path in CONFIGS:assert sha(IN/path)==payload['inputHashes'][path],path
ST.mkdir();(ST/'packages').mkdir()
for path in ['package.json','pnpm-lock.yaml','pnpm-workspace.yaml','tsconfig.base.json']:
    shutil.copy2(LIVE/path,ST/path)
for path in ['node_modules','docs','rag']:(ST/path).symlink_to(LIVE/path,target_is_directory=True)
(ST/'packages/mobile').symlink_to(LIVE/'packages/mobile',target_is_directory=True)
shutil.copytree(LIVE/'packages/shared',ST/'packages/shared',ignore=shutil.ignore_patterns('node_modules','.turbo','*.tsbuildinfo'))
subprocess.run(['rsync','-a','--exclude=.next','--exclude=node_modules','--exclude=.env*','--exclude=.turbo','--exclude=.DS_Store','--exclude=*.tsbuildinfo','--exclude=.telemetry',str(LIVE/'packages/web')+'/',str(ST/'packages/web')+'/'],check=True)
(ST/'packages/web/node_modules').symlink_to(LIVE/'packages/web/node_modules',target_is_directory=True)
for path in CONFIGS:shutil.copy2(IN/path,ST/'packages/web'/path)
shutil.copy2(IN/'input.json',ST/'input.json')
tools=ST/'.tools';(tools/'bin').mkdir(parents=True)
shim=tools/'bin/pnpm';shim.write_text('#!/bin/sh\nexec corepack pnpm@9.15.9 "$@"\n');shim.chmod(0o755)
script=ST/'check-build.sh'
script.write_text('''#!/usr/bin/env bash
set -euo pipefail
ST=/var/tmp/hiraia-code54-web-20261124
export COREPACK_HOME="$ST/.tools/corepack" PATH="$ST/.tools/bin:$PATH"
export NEXT_TELEMETRY_DISABLED=1 HIRAIA_DB_PATH="$ST/fixture.db" NODE_OPTIONS=--max-old-space-size=3072
cd "$ST"
test "$(pnpm --version)" = 9.15.9
pnpm --filter @hiraia/web type-check > "$ST/type-check.log" 2>&1
pnpm --filter @hiraia/web lint > "$ST/lint.log" 2>&1
pnpm --filter @hiraia/web build > "$ST/build.log" 2>&1
''')
script.chmod(0o755)
print(json.dumps({'status':'STAGED_SOURCE_ONLY','stage':str(ST),'buildScript':str(script),'productionWrites':False}))
