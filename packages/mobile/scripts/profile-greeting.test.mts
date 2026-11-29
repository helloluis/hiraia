import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LANGUAGE_OPTIONS } from '../src/config/languages';
import { greetingWords, startGreetingCycle } from '../src/profiles/greetingCycle';
test('only enabled shipping UI languages have greetings, with current language first', () => {
  for (const lang of [null,'tagalog','english','cebuano'] as const) {
    const words=greetingWords(lang);assert.equal(words.length,3);assert.equal(new Set(words).size,3);
    assert.equal(words[0],lang==='english'?'Hello':lang==='cebuano'?'Maayong adlaw':'Kumusta');
    assert.ok(words.slice(0,3).includes('Hello'));assert.ok(words.slice(0,3).includes('Kumusta'));
    assert.deepEqual(new Set(words),new Set(['Kumusta','Hello','Maayong adlaw']));
    assert.equal(words.length,LANGUAGE_OPTIONS.filter(x=>!x.comingSoon).length);
  }
});
function fixture() {
  const pending:{kind:string,ms:number,value?:number,done:()=>void,cancelled:boolean}[]=[];
  const shown:number[]=[];
  const add=(kind:string,ms:number,done:()=>void,value?:number)=>{const job={kind,ms,done,value,cancelled:false};pending.push(job);return ()=>{job.cancelled=true;};};
  const stop=startGreetingCycle({count:3,show:i=>shown.push(i),later:(done,ms)=>add('wait',ms,done),fade:(v,ms,done)=>add('fade',ms,done,v)});
  const step=()=>{const job=pending.shift()!;assert.ok(job);if(!job.cancelled)job.done();return job;};
  return {pending,shown,stop,step};
}
test('replace only at zero opacity, then fade in; 3.2s calm cycle and wrap',()=>{
 const f=fixture();
 for(let i=1;i<=7;i++) {
  assert.equal(f.step().ms,2560);assert.equal(f.shown.length,i-1);
  const out=f.step();assert.equal(out.value,0);assert.equal(out.ms,320);assert.equal(f.shown.at(-1),i%3);
  assert.equal(f.step().ms,16);const enter=f.step();assert.equal(enter.value,1);assert.equal(enter.ms,320);
 }
 f.stop();
});
for(const stage of [0,1,2,3])test(`cleanup cancels cycle at stage ${stage}, including late callbacks`,()=>{
 const f=fixture();for(let i=0;i<stage;i++)f.step();const shown=[...f.shown];f.stop();
 while(f.pending.length)f.pending.shift()!.done();
 assert.deepEqual(f.shown,shown);assert.equal(f.pending.length,0);
});
