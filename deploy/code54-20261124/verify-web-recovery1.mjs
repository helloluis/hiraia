import {chromium} from '/home/b11/code/hiraia/node_modules/.pnpm/playwright@1.58.2/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const [base, evidence, label] = process.argv.slice(2);
assert.ok(base && evidence && label);
const read = name => JSON.parse(fs.readFileSync(`${evidence}/${name}`));
const expected = read('expected-platform-releases.json').platforms;
const baseline = read('manifest-before.json');
const other = read('other-manifests-before.json');
const windows = read('windows-before.json');
const headers = {'User-Agent':'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36'};
const report = {base,label,at:new Date().toISOString(),manifests:{},browser:[],ota:{}};
for (const suffix of ['', '?platform=android', '?platform=chromeos', '?app=tala', '?platform=invalid']) {
  const r=await fetch(`${base}/api/app/manifest${suffix}`,{headers});
  const body=await r.json();
  assert.equal(r.status,suffix.includes('invalid')?400:200);
  assert.equal(r.headers.get('cache-control'),'no-store');
  if (suffix.includes('tala')) assert.deepEqual(body,other['?app=tala']);
  else if (!suffix.includes('invalid')) {
    const platform=suffix.includes('chromeos')?'chromeos':'android';
    assert.equal(body.platform,platform);
    assert.deepEqual(body.app,expected[platform]);
    for (const key of Object.keys(baseline).filter(k=>!['app','platform'].includes(k))) assert.deepEqual(body[key],baseline[key]);
  }
  report.manifests[suffix]={status:r.status,cache:r.headers.get('cache-control'),body};
}
const html=await (await fetch(base,{headers})).text();
for (const item of Object.values(expected)) assert.ok(html.includes(item.url)&&html.includes(item.sha256));
assert.ok(html.includes('0.5.1'));
assert.ok(!html.includes('hiraia-v0p5p0.apk')&&!html.includes('hiraia-v0p5p1-rc2-code53-d467841d.apk'));
const otaBefore=read('ota-before.json');
for (const [platform,item] of Object.entries(expected)) {
  const r=await fetch(`${base}/api/updates/manifest`,{headers:{...headers,'expo-protocol-version':'1','expo-platform':'android','expo-runtime-version':item.runtime,'eas-client-id':'6f1d0c2e-5b7a-4c1e-9d3f-2a8b4c6d8e0f'}});
  report.ota[platform]={status:r.status,body:await r.text(),expoProtocol:r.headers.get('expo-protocol-version'),cache:r.headers.get('cache-control')};
  assert.deepEqual(report.ota[platform],otaBefore[platform]);
}
if (base==='https://hiraia.org') {
  report.legacyRedirects={};
  for (const alias of ['hiraia.apk','hiraia-chromeos.apk']) {
    const r=await fetch(`${base}/models/${alias}`,{headers,redirect:'manual'});
    const prior=read('legacy-baseline-after-rollback.json').requests[`/models/${alias}`];
    assert.ok(prior,'Missing observed pre-release legacy baseline');
    assert.equal(r.status,prior.status);assert.equal(r.headers.get('location'),prior.location);
    report.legacyRedirects[alias]={status:r.status,location:r.headers.get('location'),unchangedFromBaseline:true};
  }
}
const browser=await chromium.launch({headless:true});
try {
  for (const viewport of [{width:393,height:902},{width:1280,height:900}]) {
    const context=await browser.newContext({viewport,reducedMotion:'reduce',userAgent:headers['User-Agent']});
    await context.route('**/*',async route=>{
      const req=route.request();
      if(new URL(req.url()).origin!==new URL(base).origin||!['GET','HEAD'].includes(req.method())) return route.abort();
      return route.continue();
    });
    const page=await context.newPage(),errors=[],missing=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('response',r=>{if(r.status()>=400&&r.url().includes('/_next/')) missing.push([r.url(),r.status()]);});
    await page.goto(`${base}/#download-android`,{waitUntil:'networkidle'});
    for (const [platform,tab,download] of [['android','Android','Download for Android'],['chromeos','ChromeOS Preview','Download for ChromeOS']]) {
      await page.getByRole('tab',{name:tab,exact:true}).click();
      const card=page.locator(`#download-${platform}`);await card.scrollIntoViewIfNeeded();
      assert.equal(await card.locator('a[download]').getAttribute('href'),expected[platform].url);
      assert.ok((await card.innerText()).includes('v0.5.1'));
      await card.getByText('Installation & requirements',{exact:true}).click();
      assert.ok((await card.innerText()).includes('in-app update checks are disabled'));
      await card.getByText('Verify this download',{exact:true}).click();
      assert.ok((await card.innerText()).includes(expected[platform].sha256));
      await card.screenshot({path:`${evidence}/${label}-${platform}-${viewport.width}.png`});
    }
    await page.getByRole('tab',{name:'Windows Preview',exact:true}).click();
    assert.equal(await page.locator('#download-windows a[download]').getAttribute('href'),windows.url);
    assert.ok((await page.locator('body').innerText()).includes('app includes Filipino and English voices for offline use.'));
    await page.goto(`${base}/faq`,{waitUntil:'networkidle'});
    assert.ok((await page.textContent('body')).includes('0.5.1'));
    assert.deepEqual(errors,[]);assert.deepEqual(missing,[]);
    report.browser.push({viewport,hydrationErrors:errors,missingNextAssets:missing,androidAndChromeosDownloads:'PASS',windowsUnchanged:true,faq:'PASS'});
    await context.close();
  }
} finally {await browser.close();}
report.status='PASS';fs.writeFileSync(`${evidence}/${label}-web-verification.json`,JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({status:report.status,browser:report.browser}));
