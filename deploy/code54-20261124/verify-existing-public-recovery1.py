"""Retain the full public downloads; confirm unchanged immutable bytes and endpoints."""
from pathlib import Path
import datetime, hashlib, json, urllib.request
E = Path('/data/hiraia/apk-recovery-20261123-229734b9/publication-14')
prior = json.loads((E/'public-downloads/receipt.json').read_text()); assert prior['status']=='passed'
expected = json.loads((E/'expected-platform-releases.json').read_text())['platforms']
out=E/'recovery1-immutable-recheck.json'; assert not out.exists()
headers={'User-Agent':'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36'}
record={'status':'running','at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'fullDownloadReceipt':'public-downloads/receipt.json','platforms':{}}
for platform,item in expected.items():
    saved=prior['platforms'][platform]; path=E/'public-downloads'/saved['path']
    with path.open('rb') as stream: assert hashlib.file_digest(stream,'sha256').hexdigest()==item['sha256']
    assert path.stat().st_size==item['bytes'] and saved['measured']['sha256']==item['sha256']
    with urllib.request.urlopen(urllib.request.Request(item['url'],headers=headers,method='HEAD'),timeout=30) as response:
        assert response.status==200 and int(response.headers['Content-Length'])==item['bytes']
        assert response.headers['ETag']==saved['headers']['ETag']
    with urllib.request.urlopen(urllib.request.Request(item['url'],headers={**headers,'Range':'bytes=0-4095'}),timeout=30) as response:
        assert response.status==206 and response.headers['Content-Range']==f'bytes 0-4095/{item["bytes"]}'
        with path.open('rb') as stream: assert response.read()==stream.read(4096)
    record['platforms'][platform]={'sha256':item['sha256'],'fullDownloadedBytesRehashed':True,'publicEtagUnchanged':True,'publicRangeMatches':True}
record['status']='passed';out.write_text(json.dumps(record,indent=2)+'\n');print(json.dumps(record,indent=2))
