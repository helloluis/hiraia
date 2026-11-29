import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {prepare} from '../src/voice/v05/frontend.ts';
import {encode} from '../src/voice/tokenizer.ts';
import {speechChunks} from '../src/voice/chunk.ts';
import {normalizeForSpeech} from '../src/voice/normalize.ts';
for(const [model,language,id,texts] of [
 ['english-r0','english','en',['The paper bridge holds the coins.','Now, the water evaporates.','Measure 1.5 m; compare 75 cm.','k, a! 🧪']],
 ['filipino-r0','tagalog','tl',['Ang halaman ay nasa paso.','May 17 lapis sa kahon.','Joaquin, tingnan ang tubig.','a, k! 🧪']],
] as const) for(const text of texts) test(`${model}: existing shipped tokenizer parity: ${text}`,()=>{
 const voice=JSON.parse(readFileSync(new URL(`../assets/voices/${id}/voice.json`,import.meta.url),'utf8'));
 const actual=prepare(text,model);const expected=speechChunks(normalizeForSpeech(text,language)).map(p=>({...p,ids:encode(p.text,voice.vocab)}));
 assert.deepEqual(actual.parts,expected);assert.equal(actual.sampleRate,16000);
 for(const part of actual.parts){assert.ok(part.ids.length>1);assert.ok(part.ids.every(Number.isInteger));assert.doesNotThrow(()=>BigInt64Array.from(part.ids,BigInt));assert.equal(part.ids[0],0);assert.equal(part.ids.at(-1),0);}
});
