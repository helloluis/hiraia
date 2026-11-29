import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {cardSpeechInput} from '../src/voice/v05/cardInput.ts';
import {prepare,bindPhonemizer} from '../src/voice/v05/frontend.ts';
import fixture from '../src/voice/v05/card-failure-cases.json';
import frozenCases from '../src/voice/v05/cases.json';
import {inputDiagnostic,voiceEvent,voiceEvents} from '../src/voice/v05/diagnostics.ts';
const before=process.env.HIRAIA_TEST_RC3_INPUT==='1';
const input=before?(x:string)=>x:cardSpeechInput;
const cache=new Map<string,string>();
bindPhonemizer(text=>{
 if(!cache.has(text)) {
  const py=process.env.HIRAIA_PHONES_PYTHON!;
  const data=process.env.HIRAIA_ESPEAK_DATA!;
  assert.ok(py&&data,'Use pinned local eSpeak bridge paths');
  const r=spawnSync(py,['-c',`import sys\nfrom piper import espeakbridge as e\ne.initialize(sys.argv[1])\ne.set_voice('en-us')\nfor p,t,b in e.get_phonemes(sys.stdin.read()):print(p+'\\t'+t+'\\t'+str(int(b)))`,data],{input:text,encoding:'utf8'});
  assert.equal(r.status,0,r.stderr);cache.set(text,r.stdout);
 }
 return cache.get(text)!;
});
const c=fixture.target;
test('exact ffct-22917 body reaches frozen Filipino frontend as ordinary spoken text',()=>{
 const p=prepare(input(c.tl),'filipino');
 assert.equal(p.parts.length,1);
 assert.equal(p.parts[0]!.text,'Bakit umiinit ang mga palad natin kapag pinagkukuskos? Gumagawa ng init ang pagkikiskis!');
 assert.deepEqual(p,prepare(c.tl.replace('\n\n',' '),'filipino'));
});
test('three real successful lesson inputs followed by exact card and repeat',()=>{
 for(const text of [...fixture.preceding.map(x=>x.tl),c.tl,c.tl]){
  const p=prepare(input(text),'filipino');assert.ok(p.parts[0]!.ids.every(Number.isInteger));
 }
});
test('title alone succeeds before adaptation; title is not a necessary cause',()=>{
 assert.doesNotThrow(()=>prepare(c.title_tl,'filipino'));
 assert.throws(()=>prepare(c.tl,'filipino'),/unsupported digits, controls or markup/);
 assert.doesNotThrow(()=>prepare(input(c.title_tl+'. '+c.tl),'filipino'));
});
for(const sep of ['\n','\n\n','\r\n','\t',' \n  \t'])test('layout separator '+JSON.stringify(sep),()=>{
 assert.equal(input('Ang halaman.'+sep+'Nasa paso.'),'Ang halaman. Nasa paso.');
});
test('preserves plain inputs and strict rejection of non-layout controls and markup',()=>{
 for(const s of ['Now, the water evaporates.','Joaquin, tingnan ang tubig.','May 17 lapis sa kahon.','  Dalawang  puwang.','bituín; tubig: lupa!'])assert.equal(input(s),s);
 for(const bad of ['Ang\u0000halaman.','Ang\u001bhalaman.','<halaman>'])assert.throws(()=>prepare(input(bad),'filipino'));
});
test('all 62 frozen release inputs are byte-identical at the new card boundary',()=>{
 assert.equal(frozenCases.length,62);
 for(const c of frozenCases)assert.equal(cardSpeechInput(c.text),c.text,c.id);
});
test('short, long, English and both R0 controls retain spoken input behavior',()=>{
 for(const model of ['english-rc','english-r0','filipino-r0']){
  const text=model.startsWith('english')?c.en:c.tl;
  assert.deepEqual(prepare(input(text),model),prepare(text.replace(/\n\n/g,' '),model));
 }
 assert.doesNotThrow(()=>prepare(input([c.tl,c.tl,c.tl].join('\n\n')),'filipino'));
});
test('local diagnostics stay bounded and exclude text',()=>{
 const diagnostic=inputDiagnostic(c.tl);assert.equal(diagnostic.layoutBreaks,2);assert.ok(!JSON.stringify(diagnostic).includes('Bakit'));
 for(let i=0;i<70;i++)voiceEvent('fixture',{index:i,error:'x'.repeat(900)});
 assert.equal(voiceEvents().length,64);assert.equal(voiceEvents()[0]!.detail.index,6);assert.equal((voiceEvents()[0]!.detail.error as string).length,500);
});
